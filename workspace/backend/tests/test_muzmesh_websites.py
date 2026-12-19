"""Muzmesh websites: people manage the list, agents read it, status checks stay on public https hosts."""

import asyncio

import pytest

from app.muzmesh.websites import router as websites_router
from app.muzmesh.websites import status
from tests.test_browser_contexts import _create_workspace

PERSON = {"Authorization": "Bearer person"}
SITE = {"name": "MuzMesh Creative", "liveUrl": "muzmeshcreative.com", "testUrl": "https://preview.example.com",
        "repo": "https://github.com/org/site", "owner": "codex-2", "notes": "Main site"}


@pytest.fixture
def ws(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MUZMESH_WEBSITES_DIR", str(tmp_path))
    return _create_workspace(client)


def _url(ws, path=""):
    return f"/v1/muzmesh/websites{path}?network={ws['id']}"


def _agent(ws):
    return {"X-Workspace-Token": ws["token"]}


def test_people_add_edit_remove_and_agents_only_read(client, ws, monkeypatch):
    assert client.post(_url(ws), json=SITE, headers=_agent(ws)).status_code == 403
    monkeypatch.setattr(websites_router, "_verify_workspace_access", lambda *a, **k: True)
    site = client.post(_url(ws), json=SITE, headers=PERSON).json()["data"]["site"]
    assert site["liveUrl"] == "https://muzmeshcreative.com" and site["repo"] == "org/site"

    seen = client.get(_url(ws), headers=_agent(ws)).json()["data"]
    assert [s["name"] for s in seen["sites"]] == ["MuzMesh Creative"] and seen["canEdit"] is False
    assert client.delete(_url(ws, f"/{site['id']}"), headers=_agent(ws)).status_code == 403

    edited = client.put(_url(ws, f"/{site['id']}"), json={**SITE, "name": "MuzMesh"}, headers=PERSON)
    assert edited.json()["data"]["site"]["name"] == "MuzMesh"
    assert client.delete(_url(ws, f"/{site['id']}"), headers=PERSON).status_code == 200
    assert client.get(_url(ws), headers=PERSON).json()["data"]["sites"] == []


@pytest.mark.parametrize("bad", [
    {"liveUrl": "http://muzmesh.com"}, {"liveUrl": "https://user:pw@muzmesh.com"},
    {"liveUrl": ""}, {"name": ""}, {"repo": "not a repo"}, {"owner": "bad owner!"},
])
def test_bad_fields_are_refused(client, ws, monkeypatch, bad):
    monkeypatch.setattr(websites_router, "_verify_workspace_access", lambda *a, **k: True)
    assert client.post(_url(ws), json={**SITE, **bad}, headers=PERSON).status_code == 400


def test_private_hosts_are_never_fetched(monkeypatch):
    status._cache.clear()
    called = []
    monkeypatch.setattr(status.httpx, "AsyncClient", lambda *a, **k: called.append(1))
    for url in ("https://127.0.0.1/", "https://localhost/", "https://10.0.0.5/", "https://[::1]/"):
        assert asyncio.run(status.check(url))["up"] is False
    assert called == []
    assert asyncio.run(status.check(None)) is None


def test_monitor_needs_two_failures_and_reports_recovery(monkeypatch, tmp_path):
    from app.muzmesh.websites import monitor, store
    monkeypatch.setenv("MUZMESH_WEBSITES_DIR", str(tmp_path))
    store.add("ws1", {"name": "Site", "liveUrl": "https://example.com"})
    answers = iter([False, False, False, True])

    async def fake_check(url):
        return {"up": next(answers), "code": None}
    monkeypatch.setattr(monitor.status, "check", fake_check)
    sent = []
    notify = lambda *a: sent.append(a[4])
    for _ in range(4):
        asyncio.run(monitor.check_workspace("ws1", notify))
    assert sent == ["down", "up"]
    assert monitor._workspaces() == ["ws1"]
