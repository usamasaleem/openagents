"""Company brain: people set the profile and goals and decide; agents read and only propose."""

import time

import pytest

import app.access as access
from app.models import User, WorkspaceMembership
from app.muzmesh.brain import store


@pytest.fixture
def ws(workspace, tmp_path, monkeypatch, db):
    monkeypatch.setenv("MUZMESH_LESSONS_DIR", str(tmp_path))
    user = User(email="mia@acme.test", display_name="mia")
    db.add(user)
    db.flush()
    db.add(WorkspaceMembership(workspace_id=workspace["id"], user_id=user.id, role="owner"))
    db.commit()
    claims = {"email": "mia@acme.test", "name": "mia", "email_verified": True, "uid": "mia", "sub": "mia"}
    monkeypatch.setattr(access, "verify_identity_claims", lambda tok: claims if tok == "mia" else None)
    return workspace


def _agent(ws):
    return {"X-Workspace-Token": ws["token"]}


def _person(ws):
    return {"Authorization": "Bearer mia", **_agent(ws)}


def _url(ws, path=""):
    return f"/v1/muzmesh/brain{path}?network={ws['id']}"


REC = {"title": "Follow up the three quiet UAE leads", "why": "Three qualified leads have had no reply for 9 days.",
       "nextAction": "Draft a short follow-up for each", "department": "sales",
       "evidence": [{"text": "Lead records, last touch 10 Dec"}], "urgency": "high", "agent": "claude-4"}


def test_people_set_profile_and_goals_agents_only_read(client, ws):
    assert client.put(_url(ws, "/profile"), json={"markets": "UAE"}, headers=_agent(ws)).status_code == 403
    assert client.put(_url(ws, "/profile"), json={"markets": "UAE, UK"}, headers=_person(ws)).status_code == 200
    assert client.post(_url(ws, "/goals"), json={"title": "100 leads"}, headers=_agent(ws)).status_code == 403
    goal = client.post(_url(ws, "/goals"), json={"title": "100 qualified leads", "target": 100, "unit": "leads",
                                                  "deadline": "2027-01-31", "department": "sales"},
                       headers=_person(ws)).json()["data"]["goal"]
    assert goal["status"] == "active" and goal["autonomy"] == "prepare"
    seen = client.get(_url(ws), headers=_agent(ws)).json()["data"]
    assert seen["profile"]["markets"] == "UAE, UK" and seen["goals"][0]["title"] == "100 qualified leads"
    assert seen["canDecide"] is False
    r = client.put(_url(ws, f"/goals/{goal['id']}"), json={"progress": 31}, headers=_person(ws))
    assert r.json()["data"]["goal"]["progress"] == 31
    assert client.post(_url(ws, "/goals"), json={"title": "Bad date", "deadline": "soon"}, headers=_person(ws)).status_code == 400


def test_agents_propose_people_decide(client, ws):
    rec = client.post(_url(ws, "/recommendations"), json=REC, headers=_agent(ws)).json()["data"]["recommendation"]
    assert rec["status"] == "new" and rec["supported"] and rec["by"] == "claude-4" and rec["source"] == "agent"
    # The same title again returns the open one.
    again = client.post(_url(ws, "/recommendations"), json=REC, headers=_agent(ws)).json()["data"]["recommendation"]
    assert again["id"] == rec["id"]
    # An agent can't decide.
    assert client.post(_url(ws, f"/recommendations/{rec['id']}/decide"), json={"action": "approve"},
                       headers=_agent(ws)).status_code == 403
    done = client.post(_url(ws, f"/recommendations/{rec['id']}/decide"), json={"action": "approve", "taskId": "t1"},
                       headers=_person(ws)).json()["data"]["recommendation"]
    assert done["status"] == "approved" and done["taskId"] == "t1" and done["decidedBy"] == "mia@acme.test"


def test_noise_limits(client, ws):
    for i in range(3):
        assert client.post(_url(ws, "/recommendations"), json={**REC, "title": f"Sales idea number {i}"},
                           headers=_agent(ws)).status_code == 200
    r = client.post(_url(ws, "/recommendations"), json={**REC, "title": "One idea too many"}, headers=_agent(ws))
    assert r.status_code == 400 and "already has 3" in r.json()["message"]
    # Evidence-free ones are kept but marked unsupported and ranked last.
    m = client.post(_url(ws, "/recommendations"), json={**REC, "title": "Marketing hunch", "department": "marketing",
                                                        "evidence": []}, headers=_agent(ws)).json()["data"]
    assert m["recommendation"]["supported"] is False
    assert client.post(_url(ws, "/recommendations"), json={**REC, "why": "short"}, headers=_agent(ws)).status_code == 400


def test_open_recommendations_expire(ws):
    rec, _ = store.propose(ws["id"], REC, "agent", "claude-4")
    data = store.load(ws["id"])
    data["recommendations"][0]["created"] = int(time.time()) - 15 * 86400
    store._save(ws["id"], data)
    assert store.recommendations(ws["id"])[0]["status"] == "expired"
