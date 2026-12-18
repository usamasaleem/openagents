# -*- coding: utf-8 -*-
"""
AI employees: duties, the stop switch, run activity and cancel.

  GET    /v1/muzmesh/employees/duties?network=              every agent's duty (members)
  PUT    /v1/muzmesh/employees/duties/{agent}?network=      set one (the agent's owner or an admin)
  DELETE /v1/muzmesh/employees/duties/{agent}?network=      back to plain routines
  GET    /v1/muzmesh/employees/stop?network=                is background work stopped
  PUT    /v1/muzmesh/employees/stop?network=                any person can stop; only admins resume
  GET    /v1/muzmesh/employees/routines/{id}/activity       runs and skipped runs, newest first
  POST   /v1/muzmesh/employees/routines/{id}/cancel         stop the run in progress

Only signed-in people may change anything here. Agent and machine credentials
are refused, so an agent (or a page it read) can never change its own limits.
"""
from __future__ import annotations

import re
import time
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EventRecord, RoutineRecord, WorkspaceMember
from app.muzmesh.employees.gate import _tz, is_stopped, runs_today
from app.muzmesh.employees.models import AgentDuty, RoutineSkip, WorkspaceStop
from app.muzmesh.execution import targets
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(prefix="/v1/muzmesh/employees", tags=["Muzmesh employees"])

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _ctx(db: Session, network: str, token, authorization, *, person: bool):
    ws = _resolve_workspace(db, network)
    if not ws or ws.status == "deleted":
        return None, None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(ws, token, authorization):
        return None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    from app.muzmesh.usage.service import viewer_context
    c = viewer_context(db, ws, token, authorization)
    if person and (c["machine"] or not c["email"]):
        return None, None, json_response(ResponseCode.FORBIDDEN, "Only a signed-in person can change this")
    return ws, c, None


def _dto(d: AgentDuty, runs: Optional[int] = None) -> dict:
    return {
        "agent": d.agent_name, "responsibilities": d.responsibilities or "", "paused": bool(d.paused),
        "quietStart": d.quiet_start, "quietEnd": d.quiet_end, "timezone": d.timezone or "UTC",
        "dailyRunLimit": d.daily_run_limit, "runsToday": runs, "allowedTargets": list(d.allowed_targets or []),
        "escalateTo": d.escalate_to, "updatedBy": d.updated_by,
        "updatedAt": d.updated_at.isoformat() if d.updated_at else None,
    }


@router.get("/duties")
def list_duties(network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
                authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, _, err = _ctx(db, network, x_workspace_token, authorization, person=False)
    if err:
        return err
    now = datetime.now(timezone.utc)
    rows = db.execute(select(AgentDuty).where(AgentDuty.workspace_id == str(ws.id))).scalars().all()
    return success_response({
        "duties": [_dto(d, runs_today(db, str(ws.id), d.agent_name, now, _tz(d.timezone))) for d in rows],
        "stopped": is_stopped(db, str(ws.id)),
    })


class DutyBody(BaseModel):
    responsibilities: str = Field("", max_length=4000)
    paused: bool = False
    quietStart: Optional[int] = Field(None, ge=0, le=23)
    quietEnd: Optional[int] = Field(None, ge=0, le=23)
    timezone: str = Field("UTC", max_length=64)
    dailyRunLimit: Optional[int] = Field(None, ge=0, le=1000)
    allowedTargets: list[str] = Field(default_factory=lambda: [targets.PERSONAL])
    escalateTo: Optional[str] = Field(None, max_length=320)


@router.put("/duties/{agent}")
def put_duty(agent: str, body: DutyBody, network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
             authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    member = db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == ws.id, WorkspaceMember.agent_name == agent)).scalar_one_or_none()
    if member is None:
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    if not c["is_admin"] and (member.owner_email or "").strip().lower() != c["email"]:
        return json_response(ResponseCode.FORBIDDEN, "Only the agent's owner or an admin can set its duties")
    if (body.quietStart is None) != (body.quietEnd is None):
        return json_response(ResponseCode.BAD_REQUEST, "Set both quiet-hours times, or neither")
    try:
        from zoneinfo import ZoneInfo
        ZoneInfo(body.timezone)
    except Exception:
        return json_response(ResponseCode.BAD_REQUEST, "Unknown time zone")
    allowed = [t for t in dict.fromkeys(body.allowedTargets) if t]
    if not allowed or any(t not in targets.RESOLVERS for t in allowed):
        return json_response(ResponseCode.BAD_REQUEST, "Allowed targets must be from: " + ", ".join(targets.RESOLVERS))
    escalate = (body.escalateTo or "").strip().lower() or None
    if escalate and not _EMAIL.match(escalate):
        return json_response(ResponseCode.BAD_REQUEST, "Escalation must be an email address")
    duty = db.execute(select(AgentDuty).where(AgentDuty.workspace_id == str(ws.id), AgentDuty.agent_name == agent)).scalar_one_or_none()
    if duty is None:
        duty = AgentDuty(id=str(uuid.uuid4()), workspace_id=str(ws.id), agent_name=agent)
        db.add(duty)
    duty.responsibilities = body.responsibilities.strip() or None
    duty.paused = body.paused
    duty.quiet_start, duty.quiet_end = body.quietStart, body.quietEnd
    duty.timezone = body.timezone
    duty.daily_run_limit = body.dailyRunLimit
    duty.allowed_targets = allowed
    duty.escalate_to = escalate
    duty.updated_by = c["email"]
    duty.updated_at = datetime.now(timezone.utc)
    db.commit()
    return success_response(_dto(duty))


@router.delete("/duties/{agent}")
def delete_duty(agent: str, network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
                authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    duty = db.execute(select(AgentDuty).where(AgentDuty.workspace_id == str(ws.id), AgentDuty.agent_name == agent)).scalar_one_or_none()
    if duty is None:
        return success_response({"deleted": False})
    member = db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == ws.id, WorkspaceMember.agent_name == agent)).scalar_one_or_none()
    if not c["is_admin"] and (not member or (member.owner_email or "").strip().lower() != c["email"]):
        return json_response(ResponseCode.FORBIDDEN, "Only the agent's owner or an admin can change its duties")
    db.delete(duty)
    db.commit()
    return success_response({"deleted": True})


@router.get("/stop")
def get_stop(network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
             authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, _, err = _ctx(db, network, x_workspace_token, authorization, person=False)
    if err:
        return err
    row = db.get(WorkspaceStop, str(ws.id))
    return success_response({"stopped": bool(row and row.stopped), "by": row.stopped_by if row else None,
                             "reason": row.reason if row else None})


class StopBody(BaseModel):
    stopped: bool
    reason: Optional[str] = Field(None, max_length=500)


@router.put("/stop")
def put_stop(body: StopBody, network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
             authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    if not body.stopped and not c["is_admin"]:
        return json_response(ResponseCode.FORBIDDEN, "Only an admin can resume background work")
    row = db.get(WorkspaceStop, str(ws.id))
    if row is None:
        row = WorkspaceStop(workspace_id=str(ws.id))
        db.add(row)
    row.stopped = body.stopped
    row.stopped_by = c["email"]
    row.reason = (body.reason or "").strip() or None
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    return success_response({"stopped": row.stopped, "by": row.stopped_by, "reason": row.reason})


def _routine(db: Session, ws, routine_id: str) -> Optional[RoutineRecord]:
    return db.execute(select(RoutineRecord).where(
        RoutineRecord.id == routine_id, RoutineRecord.workspace_id == str(ws.id))).scalar_one_or_none()


@router.get("/routines/{routine_id}/activity")
def activity(routine_id: str, network: str = Query(...), limit: int = Query(20, ge=1, le=50),
             x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None),
             db: Session = Depends(get_db)):
    ws, _, err = _ctx(db, network, x_workspace_token, authorization, person=False)
    if err:
        return err
    routine = _routine(db, ws, routine_id)
    if routine is None:
        return json_response(ResponseCode.NOT_FOUND, "Routine not found")
    from app.services.routine_activity import routine_runs
    items = [{**r, "kind": "run"} for r in routine_runs(db, routine, limit=limit)]
    skips = db.execute(select(RoutineSkip).where(RoutineSkip.routine_id == routine_id, RoutineSkip.workspace_id == str(ws.id))
                       .order_by(RoutineSkip.created_at.desc()).limit(limit)).scalars().all()
    for s in skips:
        at = s.created_at if s.created_at.tzinfo else s.created_at.replace(tzinfo=timezone.utc)
        items.append({"kind": "skip", "id": s.id, "started_at": int(at.timestamp() * 1000), "status": s.reason, "summary": s.message})
    items.sort(key=lambda i: i["started_at"] or 0, reverse=True)
    return success_response({"activity": items[:limit], "routineStatus": routine.status})


@router.post("/routines/{routine_id}/cancel")
def cancel(routine_id: str, network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
           authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    routine = _routine(db, ws, routine_id)
    if routine is None:
        return json_response(ResponseCode.NOT_FOUND, "Routine not found")
    agent = routine.created_by.removeprefix("openagents:")
    now_ms = int(time.time() * 1000)
    # The connector's own Stop, scoped to the routine's channel: it ends the
    # current turn there and nothing else.
    db.add(EventRecord(id=str(uuid.uuid4()), network_id=str(ws.id), type="workspace.agent.control",
                       source=f"human:{c['email']}", target=f"openagents:{agent}",
                       payload={"action": "stop", "channel": routine.channel_name}, metadata_={},
                       timestamp=now_ms, visibility="direct"))
    db.add(RoutineSkip(id=str(uuid.uuid4()), workspace_id=str(ws.id), routine_id=routine_id, agent_name=agent,
                       reason="cancelled", message=f"Cancelled by {c['email'].split('@')[0]}.",
                       created_at=datetime.now(timezone.utc)))
    db.commit()
    return success_response({"cancelled": True})
