"""Muzmesh saved browsers: each agent keeps its own sign-ins (local mode)."""

import asyncio
import stat
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.browser import BrowserManager
from app.muzmesh import browser_profiles
from tests.test_browser_contexts import _create_workspace, _mock_manager


@pytest.fixture(autouse=True)
def _profiles(tmp_path, monkeypatch):
    monkeypatch.setenv("MUZMESH_BROWSER_PROFILES_DIR", str(tmp_path / "profiles"))
    monkeypatch.setattr("app.routers.browser.BROWSERFABRIC_API_KEY", "bf_test_key")  # manager mock stays local
    monkeypatch.setattr("app.browser.BROWSERFABRIC_API_KEY", "")


def _manager():
    manager = _mock_manager()
    manager.attach_profile = AsyncMock()
    manager.forget_profile = MagicMock()
    manager.restore_local_tab = AsyncMock()
    return manager


def _open(client, ws, **body):
    resp = client.post("/v1/browser/tabs", json={"url": "https://example.com", "network": ws["id"], **body},
                       headers={"X-Workspace-Token": ws["token"]})
    return resp.json()


def _close(client, ws, tab_id):
    client.delete(f"/v1/browser/tabs/{tab_id}", headers={"X-Workspace-Token": ws["token"]})


@patch("app.routers.browser.BrowserManager")
def test_each_agent_gets_and_reuses_its_own_browser(MockManager, client):
    manager = _manager()
    MockManager.get.return_value = manager
    ws = _create_workspace(client)

    first = _open(client, ws, source="openagents:claude-2")["data"]
    other = _open(client, ws, source="openagents:codex-2")["data"]
    assert first["context_name"] == "claude-2's browser"
    assert other["context_name"] == "codex-2's browser"
    profile = manager.attach_profile.await_args_list[0].args[1]
    assert browser_profiles.is_profile(profile)

    busy = _open(client, ws, source="openagents:claude-2")["data"]
    assert not busy.get("context_id")
    assert "already open" in busy["warnings"][0]

    _close(client, ws, first["tab_id"] if "tab_id" in first else first["id"])
    again = _open(client, ws, source="openagents:claude-2")["data"]
    assert again["context_id"] == first["context_id"]
    assert manager.open_tab.await_args.kwargs["bb_context_id"] == profile


@patch("app.routers.browser.BrowserManager")
def test_an_agent_cannot_open_another_agents_browser(MockManager, client):
    MockManager.get.return_value = _manager()
    ws = _create_workspace(client)
    mine = _open(client, ws, source="openagents:claude-2")["data"]
    _close(client, ws, mine.get("tab_id") or mine["id"])

    refused = _open(client, ws, source="openagents:codex-2", context_id=mine["context_id"])
    assert "another agent" in refused["message"]
    person = _open(client, ws, source="human:user", context_id=mine["context_id"])
    assert person["data"]["context_id"] == mine["context_id"]


@patch("app.routers.browser.BrowserManager")
def test_people_tabs_stay_temporary_and_delete_forgets_sign_ins(MockManager, client):
    manager = _manager()
    MockManager.get.return_value = manager
    ws = _create_workspace(client)
    assert not _open(client, ws, source="human:user")["data"].get("context_id")
    manager.attach_profile.assert_not_awaited()

    mine = _open(client, ws, source="openagents:claude-2")["data"]
    profile = manager.attach_profile.await_args.args[1]
    client.delete(f"/v1/browser/contexts/{mine['context_id']}", headers={"X-Workspace-Token": ws["token"]})
    manager.forget_profile.assert_called_once_with(profile)
    manager.delete_bb_context.assert_not_called()


def test_sign_ins_survive_closing_the_real_browser(tmp_path):
    cookie = {"name": "session", "value": "signed-in", "domain": "example.com", "path": "/",
              "expires": 2_000_000_000}

    async def run():
        profile = browser_profiles.new_id()
        first = BrowserManager()
        try:
            try:
                await first.open_tab("a", bb_context_id=profile)
            except Exception as error:
                if "Executable doesn't exist" in str(error):
                    pytest.skip("Chromium is not installed")
                raise
            await first._pages["a"].context.add_cookies([cookie])
        finally:
            await first.shutdown()
        saved = browser_profiles._path(profile)
        assert stat.S_IMODE(saved.stat().st_mode) == 0o600

        second = BrowserManager()
        try:
            await second.restore_local_tab("a", "about:blank", profile)
            cookies = await second._pages["a"].context.cookies()
            assert [c["value"] for c in cookies] == ["signed-in"]
            second.forget_profile(profile)
            await second.close_tab("a")
            assert not saved.exists()
        finally:
            await second.shutdown()

    asyncio.run(run())


def test_off_by_default(monkeypatch):
    monkeypatch.delenv("MUZMESH_BROWSER_PROFILES_DIR")
    assert not browser_profiles.enabled()
    assert browser_profiles.load(browser_profiles.new_id()) is None
