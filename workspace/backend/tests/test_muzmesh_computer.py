"""Muzmesh mini computers: listing, scoping and input, with docker stubbed."""

import json

import pytest

from app.muzmesh.computer import router as computer
from tests.test_browser_contexts import _create_workspace


@pytest.fixture
def setup(client, tmp_path, monkeypatch):
    ws = _create_workspace(client)
    other = _create_workspace(client)
    name = "mm-computer-abc-claude-2"
    (tmp_path / f"{name}.json").write_text(json.dumps({"workspace_id": ws["id"], "agent": "claude-2", "name": name}))
    monkeypatch.setenv("MUZMESH_COMPUTERS_DIR", str(tmp_path))
    calls = []

    async def docker(*args, **_):
        calls.append(args)
        return 0, (name.encode() if args[0] == "ps" else b"png")

    monkeypatch.setattr(computer, "docker", docker)
    return ws, other, name, calls


def _url(ws, path=""):
    return f"/v1/muzmesh/computers{path}?network={ws['id']}"


def _auth(ws):
    return {"X-Workspace-Token": ws["token"]}


def test_lists_only_this_workspaces_computers(client, setup):
    ws, other, name, _ = setup
    mine = client.get(_url(ws), headers=_auth(ws)).json()["data"]["computers"]
    assert mine == [{"name": name, "agent": "claude-2", "running": True}]
    assert client.get(_url(other), headers=_auth(other)).json()["data"]["computers"] == []
    assert client.get(_url(other, f"/{name}/screenshot"), headers=_auth(other)).status_code == 404
    assert client.get(_url(ws)).status_code == 401


def test_clicks_scale_to_the_screen_and_bad_input_is_refused(client, setup):
    ws, _, name, calls = setup
    path = _url(ws, f"/{name}/input")
    assert client.post(path, json={"kind": "click", "x": 0.5, "y": 1}, headers=_auth(ws)).status_code == 200
    assert calls[-1] == ("exec", name, "desk", "click", "640", "799")
    client.post(path, json={"kind": "type", "text": "hi; rm -rf /"}, headers=_auth(ws))
    assert calls[-1] == ("exec", name, "desk", "type", "hi; rm -rf /")  # one argument, no shell
    before = len(calls)
    for body in ({"kind": "key", "text": "a b"}, {"kind": "browser", "text": "file:///etc/passwd"}):
        assert client.post(path, json=body, headers=_auth(ws)).status_code == 400
    assert len(calls) == before


def test_nothing_without_the_setting(client, monkeypatch):
    monkeypatch.delenv("MUZMESH_COMPUTERS_DIR", raising=False)
    ws = _create_workspace(client)
    assert client.get(_url(ws), headers=_auth(ws)).json()["data"]["computers"] == []
