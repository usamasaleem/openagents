"""Today briefing: one read-only summary built from existing records."""

from datetime import date, datetime, timedelta, timezone

import pytest

from app.models import EventRecord, Issue, IssueBoard, RoutineRecord
from app.muzmesh.brain import store as brain


@pytest.fixture
def ws(workspace, tmp_path, monkeypatch):
    monkeypatch.setenv("MUZMESH_LESSONS_DIR", str(tmp_path))
    return workspace


def _get(client, ws):
    r = client.get(f"/v1/muzmesh/briefing?network={ws['id']}", headers={"X-Workspace-Token": ws["token"]})
    assert r.status_code == 200
    return r.json()["data"]


def test_empty_workspace_has_an_empty_briefing(client, ws):
    data = _get(client, ws)
    assert data["decide"] == [] and data["goals"] == [] and data["leads"]["board"] is False
    assert data["weekly"] == {"dispatches": 0, "skips": 0}
    assert data["ran"] == [] and data["skipped"] == [] and data["due"] == []


def test_briefing_gathers_decisions_leads_routines_and_due_tasks(client, ws, db):
    wid = ws["id"]
    brain.propose(wid, {"title": "Follow up quiet leads", "why": "Three qualified leads have had no reply for 9 days.", "nextAction": "Draft follow-ups",
                        "department": "sales", "evidence": [{"text": "Lead records"}], "urgency": "high"}, source="agent", by="claude-4")
    brain.add_goal(wid, {"title": "100 leads", "target": 100, "unit": "leads", "department": "sales"}, by="mia")
    board = IssueBoard(workspace_id=wid, name="Sales leads", created_by="mia")
    db.add(board)
    db.flush()
    now = datetime.now(timezone.utc)
    db.add(Issue(workspace_id=wid, board_id=board.id, title="Lead A", created_by="openagents:claude-4"))
    db.add(Issue(workspace_id=wid, title="Ship homepage", due_date=date.today() + timedelta(days=2), created_by="mia"))
    db.add(Issue(workspace_id=wid, title="Old done", due_date=date.today(), status="done", created_by="mia"))
    db.add(RoutineRecord(workspace_id=wid, channel_name="routines:claude-4", created_by="openagents:claude-4",
                         name="Sales: daily lead research", message="x", schedule_hour=4, schedule_minute=0,
                         next_fires_at=now + timedelta(hours=10), last_fired_at=now - timedelta(hours=2)))
    db.commit()
    data = _get(client, ws)
    assert [d["title"] for d in data["decide"]] == ["Follow up quiet leads"]
    assert data["goals"][0]["title"] == "100 leads"
    assert data["leads"] == {"board": True, "new": 1, "open": 1, "latest": [data["leads"]["latest"][0]]}
    assert data["ran"][0]["agent"] == "claude-4" and data["nextRuns"][0]["name"] == "Sales: daily lead research"
    assert [d["title"] for d in data["due"]] == ["Ship homepage"]


def test_weekly_counts_only_recent_routine_dispatches(client, ws, db):
    now = datetime.now(timezone.utc)
    for event_id, source, age in [
        ("recent-routine", "system:routine", 6),
        ("old-routine", "system:routine", 8),
        ("recent-agent", "openagents:helper", 1),
    ]:
        db.add(EventRecord(
            id=event_id, network_id=ws["id"], type="workspace.message.posted",
            source=source, target="channel/test",
            timestamp=int((now - timedelta(days=age)).timestamp() * 1000),
        ))
    db.commit()
    assert _get(client, ws)["weekly"] == {"dispatches": 1, "skips": 0}


def test_briefing_needs_workspace_access(client, ws):
    assert client.get(f"/v1/muzmesh/briefing?network={ws['id']}").status_code in (401, 403)
