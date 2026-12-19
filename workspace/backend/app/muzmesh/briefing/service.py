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

from app.models import EventRecord, Issue, IssueBoard, RoutineRecord, Workspace
from app.muzmesh.brain import store as brain
from app.muzmesh.brain.routine_plan import with_approval
from app.muzmesh.websites import store as sites_store

LEADS_BOARD = "Sales leads"
DONE = ("done", "closed", "cancelled", "canceled")


def _iso(value):
    return value.isoformat() if value else None


def _decide(db: Session, wid: str) -> tuple[list[dict], int]:
    now = int(time.time())
    settings = db.get(Workspace, wid).settings
    items = (with_approval(r, settings) for r in brain.recommendations(wid))
    open_ = [r for r in items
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


def _weekly(db: Session, wid: str, now: datetime) -> dict:
    from app.muzmesh.employees.models import RoutineSkip

    since = now - timedelta(days=7)
    dispatches = db.query(EventRecord).filter(
        EventRecord.network_id == wid,
        EventRecord.type == "workspace.message.posted",
        EventRecord.source == "system:routine",
        EventRecord.timestamp.between(int(since.timestamp() * 1000), int(now.timestamp() * 1000)),
    ).count()
    skips = db.query(RoutineSkip).filter(
        RoutineSkip.workspace_id == wid,
        RoutineSkip.created_at.between(since, now),
    ).count()
    return {"dispatches": dispatches, "skips": skips}


def build(db: Session, wid: str, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    decide, open_count = _decide(db, wid)
    ran, skipped, nxt = _routines(db, wid, now)
    return {
        "generatedAt": now.isoformat(),
        "decide": decide, "openRecommendations": open_count,
        "goals": _goals(wid), "weekly": _weekly(db, wid, now),
        "leads": _leads(db, wid, now),
        "sites": _sites(wid),
        "ran": ran, "skipped": skipped, "nextRuns": nxt,
        "due": _due(db, wid, now.date()),
    }


WEEKLY_SUBSCRIBERS = "muzmeshWeeklySubscribers"


def deliver_weekly(db: Session, now: datetime) -> None:
    """Deliver one inbox briefing per subscriber per UTC week."""
    from sqlalchemy import select
    from app.models import User, Workspace, WorkspaceMembership
    from app.services.notify import notify

    monday = (now - timedelta(days=now.weekday())).replace(hour=9, minute=0, second=0, microsecond=0)
    if now < monday:
        monday -= timedelta(days=7)
    week = monday.date().isoformat()
    rows = db.scalars(select(Workspace.id).where(
        Workspace.status == "active", Workspace.settings[WEEKLY_SUBSCRIBERS].isnot(None),
    )).all()
    for wid in rows:
        ws = db.scalar(select(Workspace).where(Workspace.id == wid).with_for_update())
        settings = ws.settings or {}
        subscribers = dict(settings.get(WEEKLY_SUBSCRIBERS, {}))
        pending = {email: prefs for email, prefs in subscribers.items() if prefs["week"] != week}
        if pending:
            members = set(db.scalars(select(User.email).join(
                WorkspaceMembership, WorkspaceMembership.user_id == User.id,
            ).where(WorkspaceMembership.workspace_id == wid)))
            counts = _weekly(db, wid, monday)
            waiting = _decide(db, wid)[1]
            goals = len(_goals(wid))
            for email, prefs in pending.items():
                if email not in members:
                    subscribers.pop(email)
                    continue
                if prefs["locale"] == "zh-CN":
                    title = "每周工作简报"
                    message = f"过去 7 天已派发 {counts['dispatches']} 次例行任务，跳过 {counts['skips']} 次。当前有 {goals} 个进行中的目标和 {waiting} 条待决建议。打开「今天」查看详情。"
                else:
                    title = "Weekly briefing"
                    message = f"In the past 7 days: {counts['dispatches']} routine dispatches and {counts['skips']} skipped runs. Currently: {goals} active goals and {waiting} recommendations waiting for review. Open Today for details."
                notify(db, wid, source="system:briefing", title=title, message=message,
                       push=False, recipient_email=email, kind="weekly_briefing")
                subscribers[email] = {**prefs, "week": week}
            ws.settings = {**settings, WEEKLY_SUBSCRIBERS: subscribers}
        db.commit()
