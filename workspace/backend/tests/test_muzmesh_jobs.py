"""Muzmesh jobs: an agent's standing job comes only from the fixed list."""

import json

import pytest

from tests.test_browser_contexts import _create_workspace


@pytest.fixture
def setup(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MUZMESH_LESSONS_DIR", str(tmp_path))
    ws = _create_workspace(client)
    return ws, {"X-Workspace-Token": ws["token"]}, tmp_path


def test_give_and_take_back_a_job(client, setup):
    ws, token, tmp = setup
    listed = client.get(f"/v1/muzmesh/jobs?network={ws['id']}", headers=token).json()["data"]
    assert len(listed["jobs"]) > 30 and listed["assigned"] == {}
    assert all(j["name"] and j["summary"] and j["never"] for j in listed["jobs"])

    url = f"/v1/muzmesh/jobs/claude-2?network={ws['id']}"
    assert client.put(url, json={"job": "pr-reviewer"}, headers=token).status_code == 200
    written = json.loads((tmp / f"jobs-{ws['id']}.json").read_text())["agents"]["claude-2"]
    assert written["name"] == "PR Reviewer" and "merge" in written["never"]

    assert client.put(url, json={"job": "do-anything-i-type"}, headers=token).status_code == 404
    assert client.put(url, json={"job": None}, headers=token).status_code == 200
    assert client.get(f"/v1/muzmesh/jobs?network={ws['id']}", headers=token).json()["data"]["assigned"] == {}


def test_needs_workspace_access(client, setup):
    ws, _, _ = setup
    assert client.put(f"/v1/muzmesh/jobs/claude-2?network={ws['id']}", json={"job": None}).status_code == 401


def test_accounts_reader_hides_junk(tmp_path, monkeypatch):
    import json
    from app.muzmesh.accounts import router as accounts
    monkeypatch.setenv("MUZMESH_LESSONS_DIR", str(tmp_path))
    ws = "cb1b23ea-5c64-4cf4-bc94-b9f46a4e01ca"
    (tmp_path / f"accounts-{ws}.json").write_text(json.dumps({"agents": {
        "claude-4": {"account": "backup 1", "email": "a@b.co", "primary": False, "since": "2026-12-19T00:00:00Z", "at": "x", "secret": "no"},
        "bad": "text"}}))
    rows = accounts._read(ws)
    assert rows == {"claude-4": {"account": "backup 1", "email": "a@b.co", "primary": False, "since": "2026-12-19T00:00:00Z", "at": "x", "options": [], "chosen": ""}}
    (tmp_path / f"account-choice-{ws}.json").write_text(json.dumps({"agents": {"claude-4": "a@b.co"}}))
    assert accounts._read(ws)["claude-4"]["chosen"] == "a@b.co"
    assert accounts._read("../etc") == {}
