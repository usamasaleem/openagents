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
