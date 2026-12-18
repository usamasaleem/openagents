"""Muzmesh Phase 14: AI employees. Policy gates background runs; only people change it."""
import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

import app.access as access
from app.models import Channel, EventRecord, Node, NotificationRecord, RoutineRecord, User, WorkspaceMember, WorkspaceMembership
from app.muzmesh.employees.gate import in_quiet_hours
from app.muzmesh.employees.models import AgentDuty, RoutineSkip, WorkspaceStop

AGENT = "agent-alpha"
CHANNEL = "routines:agent-alpha"


def _h(ws):
    return {"X-Workspace-Token": ws["token"]}


def _routine(db, ws):
    db.add(Channel(workspace_id=ws["id"], name=CHANNEL, title=AGENT, master_agent=AGENT, created_by="system:routine", status="active"))
    r = RoutineRecord(id=str(uuid.uuid4()), workspace_id=ws["id"], channel_name=CHANNEL, created_by=f"openagents:{AGENT}",
                      name="Daily status", message="write the status report", schedule_interval_minutes=60,
                      next_fires_at=datetime.now(timezone.utc) - timedelta(minutes=1), status="active")
    db.add(r)
    db.commit()
    return r.id


def _fire(monkeypatch):
    import app.database as database
    from app.main import _fire_due
    from tests.conftest import TestingSessionLocal
    monkeypatch.setattr(database, "SessionLocal", TestingSessionLocal)
    asyncio.run(_fire_due())


def _fires(db):
    db.expire_all()
    return db.execute(select(EventRecord).where(EventRecord.source == "system:routine")).scalars().all()


def _skips(db, rid):
    db.expire_all()
    return [s.reason for s in db.execute(select(RoutineSkip).where(RoutineSkip.routine_id == rid)).scalars()]


def _duty(db, ws, **kw):
    db.add(AgentDuty(id=str(uuid.uuid4()), workspace_id=ws["id"], agent_name=AGENT, **kw))
    db.commit()


def _member(db, ws):
    return db.execute(select(WorkspaceMember).where(WorkspaceMember.workspace_id == ws["id"], WorkspaceMember.agent_name == AGENT)).scalar_one()


def _computer(db, ws, *, online=True, signed_in=True):
    node = Node(id=str(uuid.uuid4()), workspace_id=ws["id"], owner_email="test@example.com", node_key=str(uuid.uuid4()),
                status="online", last_heartbeat=datetime.now(timezone.utc) - (timedelta(0) if online else timedelta(hours=1)),
                runtimes=[{"type": "claude", "installed": True, "ready": signed_in}])
    db.add(node)
    m = _member(db, ws)
    m.node_id, m.owner_email, m.agent_type, m.status = node.id, "test@example.com", "claude", "online"
    db.commit()


class TestScheduler:
    def test_without_a_duty_routines_fire_as_before_with_a_run_key(self, client, db, workspace, monkeypatch):
        rid = _routine(db, workspace)
        _fire(monkeypatch)
        fires = _fires(db)
        assert len(fires) == 1 and fires[0].payload["run_key"].startswith(f"{rid}:")

    def test_a_repeated_trigger_fires_once(self, client, db, workspace, monkeypatch):
        _routine(db, workspace)
        _fire(monkeypatch)
        _fire(monkeypatch)
        assert len(_fires(db)) == 1

    def test_the_stop_switch_holds_every_routine(self, client, db, workspace, monkeypatch):
        rid = _routine(db, workspace)
        db.add(WorkspaceStop(workspace_id=workspace["id"], stopped=True))
        db.commit()
        _fire(monkeypatch)
        assert _fires(db) == [] and _skips(db, rid) == ["stopped"]

    def test_a_paused_employee_does_not_run(self, client, db, workspace, monkeypatch):
        rid = _routine(db, workspace)
        _duty(db, workspace, paused=True)
        _fire(monkeypatch)
        assert _fires(db) == [] and _skips(db, rid) == ["paused"]

    def test_quiet_hours_skip(self, client, db, workspace, monkeypatch):
        rid = _routine(db, workspace)
        h = datetime.now(timezone.utc).hour
        _duty(db, workspace, quiet_start=h, quiet_end=(h + 1) % 24)
        _fire(monkeypatch)
        assert _fires(db) == [] and _skips(db, rid) == ["quiet_hours"]

    def test_an_exhausted_budget_skips_and_tells_someone_once(self, client, db, workspace, monkeypatch):
        rid = _routine(db, workspace)
        _duty(db, workspace, daily_run_limit=0, escalate_to="boss@example.com")
        _fire(monkeypatch)
        db.execute(RoutineRecord.__table__.update().values(next_fires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
        db.commit()
        _fire(monkeypatch)
        assert _fires(db) == [] and _skips(db, rid) == ["budget", "budget"]
        notes = db.execute(select(NotificationRecord).where(NotificationRecord.kind == "employee")).scalars().all()
        assert len(notes) == 1 and notes[0].recipient_email == "boss@example.com"

    def test_an_offline_computer_fails_visibly(self, client, db, workspace, monkeypatch):
        rid = _routine(db, workspace)
        _computer(db, workspace, online=False)
        _duty(db, workspace)
        _fire(monkeypatch)
        assert _fires(db) == [] and _skips(db, rid) == ["device_offline"]

    def test_signed_out_credentials_fail_visibly(self, client, db, workspace, monkeypatch):
        rid = _routine(db, workspace)
        _computer(db, workspace, signed_in=False)
        _duty(db, workspace)
        _fire(monkeypatch)
        assert _fires(db) == [] and _skips(db, rid) == ["credentials"]

    def test_a_ready_employee_runs(self, client, db, workspace, monkeypatch):
        _routine(db, workspace)
        _computer(db, workspace)
        _duty(db, workspace, daily_run_limit=5)
        _fire(monkeypatch)
        assert len(_fires(db)) == 1


def test_quiet_hours_wrap_midnight():
    assert in_quiet_hours(22, 7, 23) and in_quiet_hours(22, 7, 3) and not in_quiet_hours(22, 7, 12)
    assert in_quiet_hours(9, 17, 9) and not in_quiet_hours(9, 17, 17) and not in_quiet_hours(None, None, 3)


@pytest.fixture
def people(db, workspace, monkeypatch):
    mapping = {}
    for name, role in (("mia", "member"), ("ada", "admin")):
        email = f"{name}@acme.test"
        user = User(email=email, display_name=name)
        db.add(user)
        db.flush()
        db.add(WorkspaceMembership(workspace_id=workspace["id"], user_id=user.id, role=role))
        mapping[name] = {"email": email, "name": name, "email_verified": True, "uid": name, "sub": name}
    db.commit()
    monkeypatch.setattr(access, "verify_identity_claims", lambda tok: mapping.get(tok))
    return mapping


def _as(name, ws):
    return {"Authorization": f"Bearer {name}", **_h(ws)}


DUTY = {"responsibilities": "Post the daily status report.", "dailyRunLimit": 3, "quietStart": 22, "quietEnd": 7, "timezone": "Asia/Karachi"}


class TestPolicyApi:
    def test_agents_and_machine_tokens_cannot_change_policy(self, client, workspace):
        url = f"/v1/muzmesh/employees/duties/{AGENT}?network={workspace['id']}"
        assert client.put(url, headers=_h(workspace), json=DUTY).status_code == 403
        r = client.put(f"/v1/muzmesh/employees/stop?network={workspace['id']}", headers=_h(workspace), json={"stopped": False})
        assert r.status_code == 403

    def test_owner_sets_duties_others_cannot(self, client, db, workspace, people):
        url = f"/v1/muzmesh/employees/duties/{AGENT}?network={workspace['id']}"
        m = _member(db, workspace)
        m.owner_email = "mia@acme.test"
        db.commit()
        r = client.put(url, headers=_as("mia", workspace), json=DUTY)
        assert r.status_code == 200, r.text
        assert r.json()["data"]["allowedTargets"] == ["personal"]
        m.owner_email = "someone@acme.test"
        db.commit()
        assert client.put(url, headers=_as("mia", workspace), json=DUTY).status_code == 403
        assert client.put(url, headers=_as("ada", workspace), json=DUTY).status_code == 200  # admin
        listed = client.get(f"/v1/muzmesh/employees/duties?network={workspace['id']}", headers=_h(workspace)).json()["data"]
        assert listed["duties"][0]["responsibilities"] == DUTY["responsibilities"]

    def test_bad_values_are_refused(self, client, db, workspace, people):
        url = f"/v1/muzmesh/employees/duties/{AGENT}?network={workspace['id']}"
        for bad in ({"quietEnd": None}, {"timezone": "Mars/Base"}, {"allowedTargets": ["anywhere"]}, {"escalateTo": "nope"}, {"dailyRunLimit": -1}):
            assert client.put(url, headers=_as("ada", workspace), json={**DUTY, **bad}).status_code in (400, 422), bad

    def test_anyone_can_stop_only_admins_resume(self, client, workspace, people):
        url = f"/v1/muzmesh/employees/stop?network={workspace['id']}"
        assert client.put(url, headers=_as("mia", workspace), json={"stopped": True, "reason": "check"}).json()["data"]["stopped"] is True
        assert client.put(url, headers=_as("mia", workspace), json={"stopped": False}).status_code == 403
        assert client.put(url, headers=_as("ada", workspace), json={"stopped": False}).json()["data"]["stopped"] is False

    def test_activity_shows_skips_and_cancel_stops_the_run(self, client, db, workspace, people, monkeypatch):
        rid = _routine(db, workspace)
        _duty(db, workspace, paused=True)
        _fire(monkeypatch)
        r = client.post(f"/v1/muzmesh/employees/routines/{rid}/cancel?network={workspace['id']}", headers=_as("mia", workspace))
        assert r.status_code == 200
        stop = db.execute(select(EventRecord).where(EventRecord.type == "workspace.agent.control")).scalars().one()
        assert stop.target == f"openagents:{AGENT}" and stop.payload == {"action": "stop", "channel": CHANNEL}
        act = client.get(f"/v1/muzmesh/employees/routines/{rid}/activity?network={workspace['id']}", headers=_h(workspace)).json()["data"]
        assert {a["status"] for a in act["activity"]} == {"paused", "cancelled"}


def test_the_duty_reaches_the_agent_with_the_approval_rules(db, workspace):
    from types import SimpleNamespace
    from app.models import Workspace
    from app.muzmesh.employees.hint import add_duty_hint
    _duty(db, workspace, responsibilities="Post the daily status report.")
    event = SimpleNamespace(metadata={}, payload={"run_key": "r1:123"})
    add_duty_hint(event, [AGENT, "someone-else"], SimpleNamespace(extra={"db": db, "workspace": db.get(Workspace, workspace["id"])}))
    text = event.metadata["thread_agent_instructions"][AGENT]
    assert "daily status report" in text and "wait for a yes" in text and "r1:123" in text
    assert "someone-else" not in event.metadata["thread_agent_instructions"]


def test_the_off_switch_turns_policy_and_hint_off(client, db, workspace, monkeypatch):
    from types import SimpleNamespace
    from app.models import Workspace
    from app.muzmesh.employees.hint import add_duty_hint
    monkeypatch.setenv("MUZMESH_EMPLOYEES", "off")
    _routine(db, workspace)
    _duty(db, workspace, paused=True, responsibilities="x")
    db.add(WorkspaceStop(workspace_id=workspace["id"], stopped=True))
    db.commit()
    _fire(monkeypatch)
    assert len(_fires(db)) == 1  # nothing held: routines behave as before Phase 14
    event = SimpleNamespace(metadata={}, payload={})
    add_duty_hint(event, [AGENT], SimpleNamespace(extra={"db": db, "workspace": db.get(Workspace, workspace["id"])}))
    assert "thread_agent_instructions" not in event.metadata
