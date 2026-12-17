# -*- coding: utf-8 -*-
"""
Slash commands for agents.

  GET  /v1/muzmesh/commands/agents/{agent}/catalog?network=&channel=
        What this person may run on this agent, from the agent's own published list.
  POST /v1/muzmesh/commands/agents/{agent}/catalog/refresh
        Ask the agent's computer to republish its command list.
  POST /v1/muzmesh/commands/run
        Run one command. Checked here, on the server: role, agent ownership, the agent's
        published list, blocked and shell-like names, one-line arguments, and an explicit
        confirm for destructive commands. Every attempt is written to the audit log.
  GET  /v1/muzmesh/commands/result/{request_id}?network=&agent=
        The agent's answer, or "pending".
  GET  /v1/muzmesh/commands/audit?network=
        Admins see everyone's attempts; members see their own.

The command is never run here and never reaches a shell: the agent's computer receives a
validated name and a one-line string and hands them to its CLI's own command interface.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Header, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session
from fastapi import Depends

from app.database import get_db
from app.models import AgentGrant, EventRecord, WorkspaceMember
from app.muzmesh.commands import policy
from app.muzmesh.commands.models import CommandAudit
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(prefix="/v1/muzmesh/commands", tags=["Muzmesh commands"])

_CHANNEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9:._-]{0,199}$")
_AGENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
_ARGS_AUDIT_LEN = 200


class RunBody(BaseModel):
    network: str
    agent: str
    channel: str
    command: str
    args: str = ""
    confirm: bool = False


class RefreshBody(BaseModel):
    network: str
    channel: str


def _caller(db: Session, workspace, token: Optional[str], authorization: Optional[str]) -> dict:
    from app.muzmesh.usage.service import viewer_context
    c = viewer_context(db, workspace, token, authorization)
    return {"email": c["email"], "role": c["role"], "machine": c["machine"]}


def _workspace(db: Session, network: str, token, authorization):
    ws = _resolve_workspace(db, network)
    if not ws or ws.status == "deleted":
        return None, None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(ws, token, authorization):
        return None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    return ws, _caller(db, ws, token, authorization), None


def _agent(db: Session, ws, name: str) -> Optional[WorkspaceMember]:
    if not _AGENT_RE.match(name or ""):
        return None
    return db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == ws.id, WorkspaceMember.agent_name == name)).scalar_one_or_none()


def _has_grant(db: Session, ws, agent: str, email: Optional[str]) -> bool:
    if not email:
        return False
    return db.execute(select(AgentGrant.id).where(
        AgentGrant.workspace_id == ws.id, AgentGrant.agent_name == agent,
        AgentGrant.grantee_email == email, AgentGrant.revoked_at.is_(None)).limit(1)).first() is not None


def _decide(db: Session, ws, member: WorkspaceMember, caller: dict, command: Optional[str] = None) -> policy.Decision:
    return policy.authorize(
        role=caller["role"], email=caller["email"], machine=caller["machine"],
        agent_owner=member.owner_email, agent_visibility=member.visibility,
        has_admin_grant=_has_grant(db, ws, member.agent_name, caller["email"]),
        owner_only=bool(command and policy.is_owner_only(command)),
    )


def _latest_catalog(db: Session, ws, agent: str) -> Optional[dict]:
    row = db.execute(
        select(EventRecord).where(
            EventRecord.network_id == ws.id,
            EventRecord.type == "workspace.message.posted",
            EventRecord.source == f"openagents:{agent}",
            EventRecord.payload["message_type"].as_string() == "runtime_catalog",
        ).order_by(EventRecord.timestamp.desc()).limit(1)).scalar_one_or_none()
    if not row:
        return None
    cat = (row.metadata_ or {}).get("runtime_catalog")
    if not isinstance(cat, dict):
        return None
    return {**cat, "_at": row.timestamp}


def _audit(db: Session, ws, *, agent: str, channel: Optional[str], caller: dict, command: str, args: str,
           allowed: bool, reason: str, request_id: Optional[str] = None,
           destructive: bool = False, confirmed: bool = False) -> None:
    db.add(CommandAudit(
        workspace_id=ws.id, agent_name=agent, channel=channel, request_id=request_id,
        command=(command or "")[:80], args=(args or "")[:_ARGS_AUDIT_LEN] or None,
        actor_email=caller.get("email"), actor_role=caller.get("role"),
        decision="allowed" if allowed else "denied", reason=reason,
        destructive=destructive, confirmed=confirmed))


def _deny(db: Session, ws, member_name: str, channel, caller, command, args, d: policy.Decision,
          code: ResponseCode = ResponseCode.FORBIDDEN, destructive: bool = False):
    _audit(db, ws, agent=member_name, channel=channel, caller=caller, command=command, args=args,
           allowed=False, reason=d.reason, destructive=destructive)
    db.commit()
    return json_response(code, d.message or "Not allowed", {"reason": d.reason})


def _universal_list(owner_ok: bool) -> list[dict]:
    out = []
    for name, spec in policy.UNIVERSAL.items():
        if spec.get("owner_only") and not owner_ok:
            continue
        out.append({"name": name, "description": spec["desc"], "argumentHint": spec.get("hint", ""),
                    "aliases": spec.get("aliases", []), "supported": True,
                    "destructive": name in policy.DESTRUCTIVE_UNIVERSAL, "source": "runtime"})
    return out


def _can_view_channel(db: Session, ws, token, authorization, channel: str) -> bool:
    from app.services.visibility import can_view_channel_name, resolve_viewer
    viewer = resolve_viewer(db, ws, token, authorization)
    return can_view_channel_name(db, str(ws.id), viewer, channel)


@router.get("/agents/{agent}/catalog")
def get_catalog(agent: str, network: str = Query(...), channel: str = Query(""),
                x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None),
                db: Session = Depends(get_db)):
    ws, caller, err = _workspace(db, network, x_workspace_token, authorization)
    if err:
        return err
    member = _agent(db, ws, agent)
    if not member:
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    d = _decide(db, ws, member, caller)
    if not d.allowed:
        return success_response({"canRun": False, "reason": d.reason, "message": d.message, "commands": []})
    owner_ok = (member.owner_email or "").lower() == (caller["email"] or "") or d.reason == "admin_shared"
    cat = _latest_catalog(db, ws, agent)
    if cat:
        cmds = []
        for c in cat.get("commands", []):
            n = c.get("name")
            if not isinstance(n, str) or policy.validate_command(n, "").allowed is False:
                continue
            if policy.is_owner_only(n) and not owner_ok:
                continue
            cmds.append({**{k: c.get(k) for k in ("name", "description", "argumentHint", "aliases", "supported", "source")},
                         "destructive": policy.is_destructive(n)})
        body = {"canRun": True, "runtime": cat.get("runtime"), "version": cat.get("version"),
                "reportedAt": cat.get("_at"), "stale": False, "commands": cmds}
    else:
        body = {"canRun": True, "runtime": None, "stale": True, "commands": _universal_list(owner_ok),
                "message": "This agent has not reported its own commands yet."}
    body["agentOnline"] = (member.status or "") == "online"
    return success_response(body)


@router.post("/agents/{agent}/catalog/refresh")
def refresh_catalog(agent: str, body: RefreshBody,
                    x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None),
                    db: Session = Depends(get_db)):
    ws, caller, err = _workspace(db, body.network, x_workspace_token, authorization)
    if err:
        return err
    member = _agent(db, ws, agent)
    if not member:
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    d = _decide(db, ws, member, caller)
    if not d.allowed:
        return json_response(ResponseCode.FORBIDDEN, d.message, {"reason": d.reason})
    if not _CHANNEL_RE.match(body.channel or "") or not _can_view_channel(db, ws, x_workspace_token, authorization, body.channel):
        return json_response(ResponseCode.NOT_FOUND, "Thread not found")
    from app.routers.workspaces import _emit_agent_control_event
    rid = uuid.uuid4().hex[:24]
    _emit_agent_control_event(db, ws, agent, "commands.list", {"channel": body.channel, "request_id": rid})
    db.commit()
    return success_response({"requestId": rid})


@router.post("/run")
def run_command(body: RunBody,
                x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None),
                db: Session = Depends(get_db)):
    ws, caller, err = _workspace(db, body.network, x_workspace_token, authorization)
    if err:
        return err
    member = _agent(db, ws, body.agent)
    if not member:
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    name = (body.command or "").strip().lstrip("/")
    args = (body.args or "").strip()
    canon = policy.canonical(name)
    destructive = policy.is_destructive(name)

    d = _decide(db, ws, member, caller, command=name)
    if not d.allowed:
        return _deny(db, ws, member.agent_name, body.channel, caller, canon, args, d, destructive=destructive)
    v = policy.validate_command(name, args)
    if not v.allowed:
        return _deny(db, ws, member.agent_name, body.channel, caller, canon, args, v, ResponseCode.BAD_REQUEST, destructive)
    c = policy.check_against_catalog(name, _latest_catalog(db, ws, member.agent_name))
    if not c.allowed:
        return _deny(db, ws, member.agent_name, body.channel, caller, canon, args, c, ResponseCode.BAD_REQUEST, destructive)
    if not _CHANNEL_RE.match(body.channel or "") or not _can_view_channel(db, ws, x_workspace_token, authorization, body.channel):
        return json_response(ResponseCode.NOT_FOUND, "Thread not found")
    if (member.status or "") != "online":
        return _deny(db, ws, member.agent_name, body.channel, caller, canon, args,
                     policy.Decision(False, "agent_offline", "This agent's computer is offline, so it cannot run commands now."),
                     ResponseCode.CONFLICT, destructive)
    if destructive and not body.confirm:
        # Not an attempt yet: nothing is sent and nothing is logged until the person confirms.
        return json_response(ResponseCode.CONFLICT, f"/{canon} cannot be undone. Confirm to run it.",
                             {"reason": "confirmation_required", "command": canon, "destructive": True})

    request_id = uuid.uuid4().hex[:24]
    requester = (caller["email"] or "user").split("@")[0][:60]
    from app.routers.workspaces import _emit_agent_control_event
    _emit_agent_control_event(db, ws, member.agent_name, "command.run", {
        "channel": body.channel, "request_id": request_id, "command": name, "args": args, "requester": requester})
    _audit(db, ws, agent=member.agent_name, channel=body.channel, caller=caller, command=canon, args=args,
           allowed=True, reason=d.reason, request_id=request_id, destructive=destructive, confirmed=bool(body.confirm))
    db.commit()
    return success_response({"requestId": request_id, "command": canon, "status": "sent"})


@router.get("/result/{request_id}")
def get_result(request_id: str, network: str = Query(...), agent: str = Query(...),
               x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None),
               db: Session = Depends(get_db)):
    ws, caller, err = _workspace(db, network, x_workspace_token, authorization)
    if err:
        return err
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", request_id or ""):
        return json_response(ResponseCode.BAD_REQUEST, "Invalid request id")
    audit = db.execute(select(CommandAudit).where(
        CommandAudit.workspace_id == ws.id, CommandAudit.request_id == request_id)).scalar_one_or_none()
    if not audit or audit.agent_name != agent:
        return json_response(ResponseCode.NOT_FOUND, "Unknown request")
    is_admin = policy.role_rank(caller["role"]) >= 2
    if not is_admin and audit.actor_email != caller["email"]:
        return json_response(ResponseCode.FORBIDDEN, "Not your command")
    rows = db.execute(select(EventRecord).where(
        EventRecord.network_id == ws.id, EventRecord.type == "workspace.message.posted",
        EventRecord.source == f"openagents:{agent}",
        EventRecord.payload["message_type"].as_string() == "command_result",
    ).order_by(EventRecord.timestamp.desc()).limit(60)).scalars().all()
    for r in rows:
        res = (r.metadata_ or {}).get("command_result") or {}
        if res.get("request_id") == request_id:
            if audit.outcome is None:
                audit.outcome = str(res.get("status") or "ok")[:20]
                audit.outcome_at = datetime.now(timezone.utc)
                db.commit()
            return success_response({"state": "done", "status": res.get("status"), "kind": res.get("kind"),
                                     "message": res.get("message"), "data": res.get("data")})
    age_ms = int(datetime.now(timezone.utc).timestamp() * 1000) - int((audit.created_at or datetime.now(timezone.utc)).timestamp() * 1000)
    return success_response({"state": "pending", "ageMs": max(0, age_ms),
                             "timedOut": age_ms > 6 * 60 * 1000})


@router.get("/audit")
def get_audit(network: str = Query(...), limit: int = Query(100, ge=1, le=500),
              x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None),
              db: Session = Depends(get_db)):
    ws, caller, err = _workspace(db, network, x_workspace_token, authorization)
    if err:
        return err
    if caller["machine"] or not caller["email"]:
        return json_response(ResponseCode.FORBIDDEN, "Sign in as a person to read the audit log")
    q = select(CommandAudit).where(CommandAudit.workspace_id == ws.id)
    if policy.role_rank(caller["role"]) < 2:
        q = q.where(CommandAudit.actor_email == caller["email"])
    rows = db.execute(q.order_by(CommandAudit.created_at.desc()).limit(limit)).scalars().all()
    return success_response({"entries": [{
        "id": a.id, "at": a.created_at.isoformat() if a.created_at else None, "agent": a.agent_name,
        "channel": a.channel, "command": a.command, "args": a.args, "actor": a.actor_email, "role": a.actor_role,
        "decision": a.decision, "reason": a.reason, "destructive": a.destructive, "confirmed": a.confirmed,
        "outcome": a.outcome, "requestId": a.request_id} for a in rows]})
