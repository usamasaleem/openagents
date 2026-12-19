# -*- coding: utf-8 -*-
"""
Daily briefing: one read-only summary for the Today page, built from records
that already exist. Nothing here asks an agent anything or spends model usage.

  decide     open recommendations, ranked, at most 5 (snoozed ones hidden)
  goals      active goals with progress against target
  leads      new leads on the "Sales leads" board in the last 7 days, open total
  sites      each website, and whether the monitor currently sees it down
  ran        routines that fired in the last 24 hours
  skipped    routine runs that did not start in the last 24 hours, and why
  upcoming   next routine runs, and open tasks due in the next 7 days
"""
import json
import time
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models import Issue, IssueBoard, RoutineRecord
from app.muzmesh.brain import store as brain
from app.muzmesh.websites import store as sites_store

LEADS_BOARD = "Sales leads"
DONE = ("done", "closed", "cancelled", "canceled")


def _iso(value):
    return value.isoformat() if value else None


def _decide(wid: str) -> tuple[list[dict], int]:
    now = int(time.time())
    open_ = [r for r in brain.recommendations(wid)
             if r.get("status") == "new" or (r.get("status") == "snoozed" and r.get("snoozedUntil", 0) <= now)]
    ranked = brain.rank(open_)
    keep = ("id", "title", "why", "nextAction", "department", "urgency", "confidence", "supported", "agent", "created")
    return [{k: r.get(k) for k in keep} for r in ranked[:5]], len(open_)


def _goals(wid: str) -> list[dict]:
    out = []
    for g in brain.load(wid).get("goals", []):
        if g.get("status") != "active":
            continue
        out.append({k: g.get(k) for k in ("id", "title", "target", "unit", "progress", "deadline", "department")})
    return out


def _leads(db: Session, wid: str, now: datetime) -> dict:
    board = db.query(IssueBoard).filter(IssueBoard.workspace_id == wid, IssueBoard.name == LEADS_BOARD).first()
    if not board:
        return {"board": False, "new": 0, "open": 0, "latest": []}
    q = db.query(Issue).filter(Issue.workspace_id == wid, Issue.board_id == board.id)
    open_q = q.filter(~Issue.status.in_(DONE))
    recent = q.filter(Issue.created_at >= now - timedelta(days=7)).order_by(Issue.created_at.desc()).all()
    return {"board": True, "new": len(recent), "open": open_q.count(),
            "latest": [{"id": i.id, "number": i.number, "title": i.title} for i in recent[:3]]}


def _sites(wid: str) -> list[dict]:
    base = sites_store.folder()
    state = {}
    if base is not None:
        try:
            state = json.loads((base / f"monitor-{wid}.json").read_text())
        except (OSError, ValueError):
            state = {}
    out = []
    for s in sites_store.load(wid):
        urls = [u for u in (s.get("liveUrl"), s.get("testUrl")) if u]
        down = [u for u in urls if (state.get(u) or {}).get("down")]
        out.append({"name": s.get("name"), "liveUrl": s.get("liveUrl"), "down": down, "watched": bool(state)})
    return out


def _routines(db: Session, wid: str, now: datetime) -> tuple[list[dict], list[dict], list[dict]]:
    rows = db.query(RoutineRecord).filter(RoutineRecord.workspace_id == wid, RoutineRecord.status != "cancelled").all()
    agent = lambda r: (r.created_by or "").split(":", 1)[-1]
    ran = [{"name": r.name, "agent": agent(r), "at": _iso(r.last_fired_at)}
           for r in rows if r.last_fired_at and r.last_fired_at >= now - timedelta(hours=24)]
    nxt = sorted(({"name": r.name, "agent": agent(r), "at": _iso(r.next_fires_at), "paused": r.status == "paused"}
                  for r in rows if r.next_fires_at), key=lambda x: x["at"])[:5]
    skipped = []
    try:
        from app.muzmesh.employees.models import RoutineSkip
        names = {r.id: r.name for r in rows}
        for s in (db.query(RoutineSkip).filter(RoutineSkip.workspace_id == wid,
                                               RoutineSkip.created_at >= now - timedelta(hours=24))
                  .order_by(RoutineSkip.created_at.desc()).limit(10).all()):
            skipped.append({"name": names.get(s.routine_id, "A routine"), "agent": s.agent_name,
                            "reason": s.reason, "message": s.message, "at": _iso(s.created_at)})
    except Exception:  # the employees extension may be off
        db.rollback()
    return ran, skipped, nxt


def _due(db: Session, wid: str, today: date) -> list[dict]:
    rows = (db.query(Issue).filter(Issue.workspace_id == wid, Issue.due_date.isnot(None),
                                   Issue.due_date <= today + timedelta(days=7), ~Issue.status.in_(DONE))
            .order_by(Issue.due_date).limit(8).all())
    return [{"id": i.id, "number": i.number, "title": i.title, "due": i.due_date.isoformat(),
             "overdue": i.due_date < today, "assignee": i.assignee_name or i.assignee} for i in rows]


def build(db: Session, wid: str, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    decide, open_count = _decide(wid)
    ran, skipped, nxt = _routines(db, wid, now)
    return {
        "generatedAt": now.isoformat(),
        "decide": decide, "openRecommendations": open_count,
        "goals": _goals(wid),
        "leads": _leads(db, wid, now),
        "sites": _sites(wid),
        "ran": ran, "skipped": skipped, "nextRuns": nxt,
        "due": _due(db, wid, now.date()),
    }
