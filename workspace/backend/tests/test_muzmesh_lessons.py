"""Muzmesh lessons: agents' proposals wait, a person's apply at once, agents see only approved."""

import pytest

from app.muzmesh.lessons import router as lessons_router
from tests.test_browser_contexts import _create_workspace


@pytest.fixture
def setup(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MUZMESH_LESSONS_DIR", str(tmp_path))
    return _create_workspace(client), _create_workspace(client), tmp_path


def _url(ws, path=""):
    return f"/v1/muzmesh/lessons{path}?network={ws['id']}"


def _agent(ws):
    return {"X-Workspace-Token": ws["token"]}


PERSON = {"Authorization": "Bearer person"}


def test_agent_proposals_wait_for_a_person(client, setup, monkeypatch):
    ws, other, tmp = setup
    r = client.post(_url(ws), json={"text": "landbook means land-book.com", "agent": "claude-2"}, headers=_agent(ws))
    assert r.status_code == 200
    lesson = r.json()["data"]["lesson"]
    assert lesson["status"] == "pending" and lesson["source"] == "agent"
    # An agent sees nothing until it is approved, and cannot approve it.
    seen = client.get(_url(ws), headers=_agent(ws)).json()["data"]
    assert seen["lessons"] == [] and seen["canDecide"] is False and seen["waiting"] == 1
    assert client.post(_url(ws, f"/{lesson['id']}/approve"), headers=_agent(ws)).status_code == 403
    assert client.delete(_url(ws, f"/{lesson['id']}"), headers=_agent(ws)).status_code == 403

    monkeypatch.setattr(lessons_router, "_verify_workspace_access", lambda *a, **k: True)
    assert client.post(_url(ws, f"/{lesson['id']}/approve"), headers=PERSON).json()["data"]["lesson"]["status"] == "approved"
    assert [i["text"] for i in client.get(_url(ws), headers=_agent(ws)).json()["data"]["lessons"]] == ["landbook means land-book.com"]


def test_a_persons_own_lesson_applies_at_once(client, setup, monkeypatch):
    ws, _, _ = setup
    monkeypatch.setattr(lessons_router, "_verify_workspace_access", lambda *a, **k: True)
    r = client.post(_url(ws), json={"text": "The studio site lives in web/"}, headers=PERSON)
    lesson = r.json()["data"]["lesson"]
    assert lesson["status"] == "approved" and lesson["source"] == "person"


def test_scoped_deduped_and_refuses_secrets(client, setup):
    ws, other, _ = setup
    text = "Show the live site, not a local build"
    first = client.post(_url(ws), json={"text": text}, headers=_agent(ws)).json()["data"]["lesson"]
    again = client.post(_url(ws), json={"text": text.upper() + "!"}, headers=_agent(ws)).json()["data"]["lesson"]
    assert first["id"] == again["id"]
    assert client.post(_url(ws), json={"text": "use key sk-live_abcdefghijklmnopqrstuvwxyz1234"}, headers=_agent(ws)).status_code == 400
    assert client.post(_url(ws), json={"text": "short"}, headers=_agent(ws)).status_code == 400
    assert client.get(_url(other), headers=_agent(other)).json()["data"]["lessons"] == []
    assert client.get(_url(ws)).status_code == 401


def test_nothing_without_the_setting(client, monkeypatch):
    monkeypatch.delenv("MUZMESH_LESSONS_DIR", raising=False)
    ws = _create_workspace(client)
    r = client.get(_url(ws), headers=_agent(ws)).json()["data"]
    assert r == {"lessons": [], "enabled": False, "canDecide": False, "waiting": 0}
    assert client.post(_url(ws), json={"text": "Some real lesson here"}, headers=_agent(ws)).status_code == 400
