"""Decide whether a due routine may start, under the policy people set.

Called by the scheduler in ``app/main.py`` after it has claimed the tick (so a
skipped run never fires twice) and before it posts the task to the agent.

Order: workspace stop switch, then — only for agents that have a duty record,
so routines nobody set up as an "employee" behave exactly as before — paused,
quiet hours, daily budget, allowed execution target, the computer being online
and the provider still signed in. A skipped run is written to
``muzmesh_routine_skips`` so it shows in the run history, and the person named
in the duty (or the routine's owner) gets one inbox note per reason a day for
problems they must fix.

The policy is only ever read from the database rows people edit. Nothing in a
message, memory or tool output is consulted, so content can't widen it.
"""
from __future__ import annotations

import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import EventRecord, Node, NotificationRecord, WorkspaceMember
from app.muzmesh.employees.models import AgentDuty, RoutineSkip, WorkspaceStop
from app.muzmesh.execution import targets

logger = logging.getLogger(__name__)

# Reasons a person has to act on; the others clear by themselves.
ESCALATE = {"device_offline", "agent_offline", "no_device", "mismatch", "credentials", "budget", "target_not_allowed"}

MESSAGES = {
    "stopped": "Background work is stopped for this workspace.",
    "paused": "This agent's background work is paused.",
    "quiet_hours": "Skipped during the agent's quiet hours.",
    "budget": "Daily run limit reached. Runs resume tomorrow or when the limit is raised.",
    "target_not_allowed": "This agent isn't allowed to run where it is set up.",
    "credentials": "The agent's AI tool is signed out on its computer. Sign in there to resume.",
}


def enabled() -> bool:
    return os.environ.get("MUZMESH_EMPLOYEES", "1").strip().lower() not in ("0", "false", "off", "no")


def _tz(name: Optional[str]) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except Exception:
        return ZoneInfo("UTC")


def in_quiet_hours(start: Optional[int], end: Optional[int], local_hour: int) -> bool:
    if start is None or end is None or start == end:
        return False
    return start <= local_hour < end if start < end else (local_hour >= start or local_hour < end)


def runs_today(db: Session, workspace_id: str, agent: str, now: datetime, tz: ZoneInfo) -> int:
    local = now.astimezone(tz)
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    start_ms = int(start.timestamp() * 1000)
    return db.execute(select(func.count()).select_from(EventRecord).where(
        EventRecord.network_id == workspace_id,
        EventRecord.type == "workspace.message.posted",
        EventRecord.source == "system:routine",
        EventRecord.timestamp >= start_ms,
        EventRecord.payload["routine_agent"].astext == agent,
    )).scalar() or 0


def is_stopped(db: Session, workspace_id: str) -> bool:
    row = db.get(WorkspaceStop, str(workspace_id))
    return bool(row and row.stopped)


def _check(db: Session, workspace, agent: str, now: datetime) -> Optional[tuple[str, str]]:
    ws_id = str(workspace.id)
    if is_stopped(db, ws_id):
        return "stopped", MESSAGES["stopped"]
    duty = db.execute(select(AgentDuty).where(AgentDuty.workspace_id == ws_id, AgentDuty.agent_name == agent)).scalar_one_or_none()
    if duty is None:
        return None
    if duty.paused:
        return "paused", MESSAGES["paused"]
    tz = _tz(duty.timezone)
    if in_quiet_hours(duty.quiet_start, duty.quiet_end, now.astimezone(tz).hour):
        return "quiet_hours", MESSAGES["quiet_hours"]
    if duty.daily_run_limit is not None and runs_today(db, ws_id, agent, now, tz) >= duty.daily_run_limit:
        return "budget", MESSAGES["budget"]
    member = db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == ws_id, WorkspaceMember.agent_name == agent)).scalar_one_or_none()
    if member is None:
        return None  # not a connector agent; nothing more to check here
    if targets.kind_of(member) not in (duty.allowed_targets or [targets.PERSONAL]):
        return "target_not_allowed", MESSAGES["target_not_allowed"]
    node = db.get(Node, member.node_id) if member.node_id else None
    from app.routers.nodes import NODE_TIMEOUT
    target = targets.resolve(member, node, now, NODE_TIMEOUT)
    if target.state not in targets.RUNNABLE:
        return target.state, target.message
    if node is not None and member.agent_type:
        state, _ = targets.runtime_state(node.runtimes or [], member.agent_type)
        if state == "not_signed_in":
            return "credentials", MESSAGES["credentials"]
    return None


def _escalate(db: Session, workspace, routine: dict, agent: str, reason: str, message: str, now: datetime) -> None:
    ws_id = str(workspace.id)
    duty = db.execute(select(AgentDuty).where(AgentDuty.workspace_id == ws_id, AgentDuty.agent_name == agent)).scalar_one_or_none()
    member = db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == ws_id, WorkspaceMember.agent_name == agent)).scalar_one_or_none()
    to = (duty.escalate_to if duty else None) or (member.owner_email if member else None)
    ref = f"employee:{routine['id']}:{reason}"
    recent = db.execute(select(NotificationRecord.id).where(
        NotificationRecord.workspace_id == ws_id, NotificationRecord.action_ref == ref,
        NotificationRecord.created_at >= now - timedelta(hours=24)).limit(1)).scalar_one_or_none()
    if recent:
        return
    from app.services.notify import notify
    notify(db, ws_id, source="system:routine", title=f"{agent} couldn't run \"{routine['name']}\"",
           message=message, priority="normal", channel_name=routine.get("channel_name"),
           recipient_email=to, kind="employee", action_ref=ref, push=False)


def check(db: Session, workspace, routine: dict, agent: str, now: Optional[datetime] = None) -> Optional[str]:
    """Return a skip reason (and record it) or None when the run may start. Never raises."""
    if not enabled():
        return None
    now = now or datetime.now(timezone.utc)
    try:
        result = _check(db, workspace, agent, now)
        if result is None:
            return None
        reason, message = result
        db.add(RoutineSkip(id=str(uuid.uuid4()), workspace_id=str(workspace.id), routine_id=routine["id"],
                           agent_name=agent, reason=reason, message=message, created_at=now))
        if reason in ESCALATE:
            _escalate(db, workspace, routine, agent, reason, message, now)
        db.commit()
        logger.info("Routine %s skipped: %s", routine["id"], reason)
        return reason
    except Exception:
        # Fail open: a policy bug must not silently stop every routine. The stop
        # switch is re-checked on its own so it still holds if the rest broke.
        db.rollback()
        logger.exception("Employee gate failed for routine %s", routine.get("id"))
        try:
            return "stopped" if is_stopped(db, str(workspace.id)) else None
        except Exception:
            return None
