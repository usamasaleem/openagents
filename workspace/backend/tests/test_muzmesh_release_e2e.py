"""Phase 15 release gate: one story through the whole product.

Two people and two agents share a private thread; an agent delegates; agents
write and revise a file; a clashing edit becomes a proposal a person accepts;
the agent's duty and approval rules reach it; a routine runs in the background
and the stop switch holds it; another workspace and a non-member can't see any
of it.
"""
import asyncio
import base64
import hashlib
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.models import EventRecord, RoutineRecord, Channel
from tests.test_issues import two_members, _bearer  # noqa: F401
from tests.test_routing_choice import thread  # noqa: F401
from tests.test_visibility import no_push  # noqa: F401

DOC = "# Launch plan\n\nintro\n\nmiddle\n\nend\n"


def _post(client, ws, ch, source, content, metadata=None, payload=None, user=None):
    headers = _bearer(user) if user else {"X-Workspace-Token": ws["token"]}
    r = client.post("/v1/events", headers=headers, json={
        "network": ws["id"], "type": "workspace.message.posted", "source": source, "target": f"channel/{ch.name}",
        "payload": {"content": content, **(payload or {})}, "metadata": metadata or {}})
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _write(client, ws, ch, agent, text, name="launch-plan.md"):
    r = client.post("/v1/files/base64", headers={"X-Workspace-Token": ws["token"]}, json={
        "network": ws["id"], "filename": name, "content_base64": base64.b64encode(text.encode()).decode(),
        "content_type": "text/markdown", "source": f"openagents:{agent}", "channel_name": ch.name, "visibility": "inherit"})
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _sha(t):
    return hashlib.sha256(t.encode()).hexdigest()


def _fire(monkeypatch):
    import app.database as database
    from app.main import _fire_due
    from tests.conftest import TestingSessionLocal
    monkeypatch.setattr(database, "SessionLocal", TestingSessionLocal)
    asyncio.run(_fire_due())


def test_the_whole_product_in_one_thread(client, db, workspace, thread, two_members, monkeypatch):
    ws, ann = workspace, "ann"
    ws_q = f"network={ws['id']}"

    # 1. Shared conversation: both people see the same thread; an agent answers.
    ask = _post(client, ws, thread, "human:x", "@agent-alpha plan the launch", user=ann)
    assert "agent-alpha" in ask["metadata"]["target_agents"]
    _post(client, ws, thread, "human:x", "I'll review it", user="ben")

    # 2. Delegation: alpha hands part of it to beta; both people can follow it.
    record = {"from": "agent-alpha", "to": "agent-beta", "request": "draft the plan"}
    handoff = _post(client, ws, thread, "openagents:agent-alpha", "@agent-beta draft the plan",
                    {"handoff": record, "explicit_targets": ["agent-beta"]}, {"handoff": record})
    for user in ("ann", "ben"):
        d = client.get(f"/v1/muzmesh/collab/delegations?{ws_q}&channel={thread.name}", headers=_bearer(user)).json()["data"]["delegations"]
        assert [x["to"] for x in d][-1] == "agent-beta"

    # 3. Artifact created, then revised in place by the other agent (one file, history kept).
    first = _write(client, ws, thread, "agent-beta", DOC)
    second = _write(client, ws, thread, "agent-alpha", DOC.replace("intro", "intro by alpha"))
    assert second["id"] == first["id"]
    fid = first["id"]
    revs = client.get(f"/v1/muzmesh/artifacts/files/{fid}/revisions?{ws_q}", headers=_bearer(ann)).json()["data"]["revisions"]
    assert len(revs) >= 2

    # 4. A clashing stale edit becomes a proposal; a person accepts it.
    _write(client, ws, thread, "agent-beta", DOC.replace("intro", "intro by alpha").replace("middle", "middle by beta"))
    out = _write(client, ws, thread, "agent-alpha", DOC.replace("intro", "intro by alpha").replace("middle", "middle by alpha"))
    assert out.get("proposed") is True
    proposal = client.get(f"/v1/muzmesh/artifacts/files/{fid}/revisions?{ws_q}", headers=_bearer(ann)).json()["data"]["revisions"][0]
    current = client.get(f"/v1/files/{fid}", headers=_bearer(ann)).content.decode()
    r = client.post(f"/v1/muzmesh/artifacts/files/{fid}/proposals/accept", headers=_bearer(ann),
                    json={"network": ws["id"], "revision_id": proposal["id"], "base_sha256": _sha(current)})
    assert r.status_code == 200, r.text
    assert "middle by alpha" in client.get(f"/v1/files/{fid}", headers=_bearer(ann)).content.decode()

    # 5. Approval boundary: a person sets the agent's duty; the agent (workspace token) can't change it.
    duty = {"responsibilities": "Post the launch status daily.", "dailyRunLimit": 5}
    url = f"/v1/muzmesh/employees/duties/agent-alpha?{ws_q}"
    assert client.put(url, headers={"X-Workspace-Token": ws["token"]}, json={**duty, "dailyRunLimit": 999}).status_code == 403
    assert client.put(url, headers=_bearer(ann), json=duty).status_code == 200  # ann owns agent-alpha
    reply = _post(client, ws, thread, "human:x", "@agent-alpha status?", user=ann)
    hint = reply["metadata"].get("thread_agent_instructions", {}).get("agent-alpha", "")
    assert "launch status" in hint and "wait for a yes" in hint

    # 6. Background run: the routine fires once per tick, and the stop switch holds it.
    def routine(agent):
        db.add(Channel(workspace_id=ws["id"], name=f"routines:{agent}", title=agent, master_agent=agent,
                       created_by="system:routine", status="active"))
        rid = str(uuid.uuid4())
        db.add(RoutineRecord(id=rid, workspace_id=ws["id"], channel_name=f"routines:{agent}", created_by=f"openagents:{agent}",
                             name="Launch status", message="post the status", schedule_interval_minutes=60,
                             next_fires_at=datetime.now(timezone.utc) - timedelta(minutes=1), status="active"))
        db.commit()
        return rid
    # agent-alpha is an employee but isn't paired to a computer: a clear, recoverable skip, not a silent drop.
    alpha_rid = routine("agent-alpha")
    _fire(monkeypatch)
    alpha = client.get(f"/v1/muzmesh/employees/routines/{alpha_rid}/activity?{ws_q}", headers=_bearer(ann)).json()["data"]["activity"]
    assert alpha[0]["status"] == "no_device"
    db.execute(RoutineRecord.__table__.update().where(RoutineRecord.id == alpha_rid).values(status="paused"))
    db.commit()
    rid = routine("agent-beta")  # no duty: plain routine
    _fire(monkeypatch)
    _fire(monkeypatch)
    fires = lambda: db.execute(select(EventRecord).where(EventRecord.source == "system:routine")).scalars().all()
    db.expire_all()
    assert len(fires()) == 1 and fires()[0].payload["run_key"].startswith(rid)
    db.add(EventRecord(id=str(uuid.uuid4()), network_id=ws["id"], type="workspace.message.posted", source="openagents:agent-beta",
                       target="channel/routines:agent-beta", payload={"content": "Status posted.", "message_type": "chat"},
                       metadata_={}, timestamp=fires()[0].timestamp + 1000))  # the run's answer
    db.commit()
    assert client.put(f"/v1/muzmesh/employees/stop?{ws_q}", headers=_bearer("ben"), json={"stopped": True}).status_code == 200
    db.execute(RoutineRecord.__table__.update().values(next_fires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
    db.commit()
    _fire(monkeypatch)
    db.expire_all()
    assert len(fires()) == 1
    act = client.get(f"/v1/muzmesh/employees/routines/{rid}/activity?{ws_q}", headers=_bearer(ann)).json()["data"]["activity"]
    assert act[0]["status"] == "stopped"

    # 7. Isolation: another workspace's token sees none of it.
    other = client.post("/v1/workspaces", json={"name": "Other", "agent_name": "x", "creator_email": "o@other.test"}).json()["data"]
    oh = {"X-Workspace-Token": other["token"]}
    assert client.get(f"/v1/files/{fid}", headers=oh).status_code in (401, 403, 404)
    assert client.get(f"/v1/muzmesh/artifacts/files/{fid}/revisions?network={other['workspaceId']}", headers=oh).status_code in (403, 404)
    assert client.get(f"/v1/muzmesh/artifacts/files/{fid}/revisions?{ws_q}", headers=oh).status_code in (401, 403)
    assert client.get(f"/v1/muzmesh/employees/routines/{rid}/activity?network={other['workspaceId']}", headers=oh).status_code == 404
    assert client.get(f"/v1/muzmesh/collab/delegations?{ws_q}&channel={thread.name}", headers=oh).status_code in (401, 403)
    assert handoff["id"]
