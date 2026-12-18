"""Muzmesh Phase 15 operations: request ids, error reports, metrics, retention."""
import time
import uuid

from sqlalchemy import select

from app.models import EventRecord, User, WorkspaceMembership
from app.muzmesh.ops import service
from app.muzmesh.ops.models import ErrorReport, RetentionPolicy
from tests.test_issues import two_members, _bearer  # noqa: F401

DAY = 86_400_000


def _admin(db, ws, name="ann"):
    u = db.execute(select(User).where(User.email == f"{name}@acme.test")).scalar_one()
    m = db.execute(select(WorkspaceMembership).where(WorkspaceMembership.user_id == u.id,
                                                     WorkspaceMembership.workspace_id == ws["id"])).scalar_one()
    m.role = "admin"
    db.commit()


def _event(db, ws, source, age_days, type_="workspace.message.posted"):
    db.add(EventRecord(id=uuid.uuid4().hex, network_id=ws["id"], type=type_, source=source,
                       target="channel/general", payload={"content": "x"},
                       timestamp=int(time.time() * 1000) - age_days * DAY))
    db.commit()


def test_request_id_is_echoed_or_made(client, workspace):
    r = client.get("/v1/muzmesh/about")
    assert len(r.headers["x-request-id"]) == 16
    r = client.get("/v1/muzmesh/about", headers={"X-Request-ID": "trace-abc-123"})
    assert r.headers["x-request-id"] == "trace-abc-123"
    r = client.get("/v1/muzmesh/about", headers={"X-Request-ID": "bad id\nwith newline"})
    assert r.headers["x-request-id"] != "bad id\nwith newline"


def test_unhandled_server_error_is_stored_once_per_fingerprint(client, db, monkeypatch):
    import app.database as database
    from tests.conftest import TestingSessionLocal
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    monkeypatch.setattr(database, "SessionLocal", TestingSessionLocal)
    app = FastAPI()

    @app.get("/v1/_mz_boom/{n}")
    def boom(n: int):
        raise RuntimeError(f"broke on item {n}")
    app.add_middleware(service.OpsMiddleware)
    c = TestClient(app, raise_server_exceptions=False)
    assert c.get("/v1/_mz_boom/1?token=secret").status_code == 500
    assert c.get("/v1/_mz_boom/2").status_code == 500
    db.expire_all()
    rows = db.execute(select(ErrorReport).where(ErrorReport.kind == "RuntimeError")).scalars().all()
    assert len(rows) == 1 and rows[0].count == 2 and rows[0].source == "server"
    assert "secret" not in (rows[0].path or "") and rows[0].request_id


def test_browser_errors_members_report_admins_read(client, db, workspace, two_members):
    q = f"network={workspace['id']}"
    body = {"kind": "TypeError", "message": "x is undefined", "path": "/w/chat?token=abc"}
    assert client.post(f"/v1/muzmesh/ops/errors?{q}", headers=_bearer("ben"), json=body).status_code == 200
    assert client.get(f"/v1/muzmesh/ops/errors?{q}", headers=_bearer("ben")).status_code == 403
    _admin(db, workspace)
    errs = client.get(f"/v1/muzmesh/ops/errors?{q}", headers=_bearer("ann")).json()["data"]["errors"]
    assert errs[0]["kind"] == "TypeError" and errs[0]["path"] == "/w/chat"
    # Another workspace's token can't report into or read this one.
    other = client.post("/v1/workspaces", json={"name": "Other", "agent_name": "agent-x", "creator_email": "o@x.test"}).json()["data"]
    assert client.get(f"/v1/muzmesh/ops/errors?{q}", headers={"X-Workspace-Token": other["token"]}).status_code == 401


def test_metrics_count_real_events(client, db, workspace, two_members):
    for src, age in [("human:ann", 0), ("human:ben", 1), ("openagents:agent-alpha", 0), ("system:routine", 0)]:
        _event(db, workspace, src, age)
    q = f"network={workspace['id']}"
    assert client.get(f"/v1/muzmesh/ops/metrics?{q}", headers=_bearer("ben")).status_code == 403
    _admin(db, workspace)
    m = client.get(f"/v1/muzmesh/ops/metrics?{q}&days=7", headers=_bearer("ann")).json()["data"]
    t = m["totals"]
    assert t["people"] >= 2 and t["agents"] >= 1 and t["runs"] == 1


def test_retention_off_by_default_admin_sets_it_and_sweep_deletes_only_old_messages(client, db, workspace, two_members, monkeypatch):
    import app.database as database
    from tests.conftest import TestingSessionLocal
    monkeypatch.setattr(database, "SessionLocal", TestingSessionLocal)
    _event(db, workspace, "human:ann", 100)
    _event(db, workspace, "human:ann", 5)
    _event(db, workspace, "system", 100, type_="network.channel.create")
    q = f"network={workspace['id']}"
    assert service.sweep_all() == 0  # no policy: nothing removed
    _admin(db, workspace)
    r = client.get(f"/v1/muzmesh/ops/retention?{q}&preview=90", headers=_bearer("ann")).json()["data"]
    assert r["messageDays"] is None and r["previewDelete"] == 1
    assert client.put(f"/v1/muzmesh/ops/retention?{q}", headers=_bearer("ann"), json={"messageDays": 7}).status_code == 422
    assert client.put(f"/v1/muzmesh/ops/retention?{q}", headers=_bearer("ben"), json={"messageDays": 90}).status_code == 403
    assert client.put(f"/v1/muzmesh/ops/retention?{q}", headers={"X-Workspace-Token": workspace["token"]},
                      json={"messageDays": 90}).status_code == 403
    assert client.put(f"/v1/muzmesh/ops/retention?{q}", headers=_bearer("ann"), json={"messageDays": 90}).json()["data"]["wouldDelete"] == 1
    assert service.sweep_all() == 1
    db.expire_all()
    left = db.execute(select(EventRecord.type).where(EventRecord.network_id == workspace["id"],
                                                     EventRecord.source.in_(["human:ann", "system"]))).scalars().all()
    assert sorted(left) == ["network.channel.create", "workspace.message.posted"]
    assert db.get(RetentionPolicy, workspace["id"]).last_deleted == 1


def test_off_switch(client, workspace, monkeypatch):
    monkeypatch.setenv("MUZMESH_OPS", "off")
    assert "x-request-id" not in client.get("/v1/muzmesh/about").headers
