# -*- coding: utf-8 -*-
"""
Execution targets for the signed-in person.

  GET /v1/muzmesh/execution/mine?network=
        Your own computers and, for Claude Code and Codex, whether you can use them right now.
        Only your own devices and agents appear. Nobody else's device is ever listed.
  GET /v1/muzmesh/execution/agents/{agent}?network=
        Where one agent runs and whether it can take work now. Others see the state only;
        the computer's name and system are shown to its owner alone.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Node, WorkspaceMember
from app.muzmesh.execution import targets
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access
from app.routers.nodes import NODE_TIMEOUT

router = APIRouter(prefix="/v1/muzmesh/execution", tags=["Muzmesh execution"])


def _person(db: Session, network: str, token, authorization):
    ws = _resolve_workspace(db, network)
    if not ws or ws.status == "deleted":
        return None, None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(ws, token, authorization):
        return None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    from app.muzmesh.usage.service import viewer_context
    c = viewer_context(db, ws, token, authorization)
    if c["machine"] or not c["email"]:
        return None, None, json_response(ResponseCode.FORBIDDEN, "Sign in as a person to see your computers")
    return ws, c, None


def _dto(t: targets.Target, *, show_device: bool) -> dict:
    return {"kind": t.kind, "state": t.state, "canRun": t.can_run, "message": t.message,
            "computer": ({"nodeId": t.node_id, "name": t.node_name, "os": t.os} if show_device and t.node_id else None)}


@router.get("/mine")
def mine(network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
         authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, c, err = _person(db, network, x_workspace_token, authorization)
    if err:
        return err
    email = c["email"]
    now = datetime.now(timezone.utc)
    nodes = db.execute(select(Node).where(
        Node.workspace_id == ws.id, Node.owner_email == email, Node.scope_channel.is_(None))).scalars().all()
    agents = db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == ws.id, WorkspaceMember.owner_email == email,
        WorkspaceMember.status != "removed")).scalars().all()
    by_node = {str(n.id): n for n in nodes}

    devices = []
    for n in nodes:
        online = targets.node_online(n, now, NODE_TIMEOUT)
        devices.append({
            "nodeId": str(n.id), "name": n.name or n.hostname, "os": n.os, "online": online,
            "lastSeenAt": n.last_heartbeat.isoformat() if n.last_heartbeat else None,
            "runtimes": [{"type": r.get("type"), "installed": bool(r.get("installed")), "ready": bool(r.get("ready")),
                          "version": r.get("version")} for r in (n.runtimes or []) if isinstance(r, dict)]})

    providers = []
    for ptype, label in targets.PROVIDERS:
        mine_agents = [a for a in agents if (a.agent_type or "").lower() == ptype and str(a.node_id or "") in by_node]
        best = None
        for a in mine_agents:
            t = targets.resolve(a, by_node[str(a.node_id)], now, NODE_TIMEOUT)
            if best is None or (t.can_run and not best[1].can_run):
                best = (a, t)
        if best:
            a, t = best
            providers.append({"type": ptype, "label": label, "state": t.state, "canRun": t.can_run,
                              "message": t.message, "agent": a.agent_name,
                              "computer": {"nodeId": t.node_id, "name": t.node_name, "os": t.os}})
            continue
        if not nodes:
            providers.append({"type": ptype, "label": label, "state": targets.NO_DEVICE, "canRun": False,
                              "message": "No computer is paired to your account yet.", "agent": None, "computer": None})
            continue
        # A computer is paired but no agent of this kind exists: say what is missing on it.
        online_nodes = [n for n in nodes if targets.node_online(n, now, NODE_TIMEOUT)]
        node = (online_nodes or nodes)[0]
        rstate, rmsg = targets.runtime_state(node.runtimes or [], ptype)
        state = "no_agent" if rstate == "ready" else rstate
        msg = "Add a {} agent on your computer to start.".format(label) if rstate == "ready" else rmsg
        if not online_nodes:
            state, msg = targets.DEVICE_OFFLINE, targets.MESSAGES[targets.DEVICE_OFFLINE]
        providers.append({"type": ptype, "label": label, "state": state, "canRun": False, "message": msg,
                          "agent": None, "computer": {"nodeId": str(node.id), "name": node.name or node.hostname, "os": node.os}})
    return success_response({"executionTarget": targets.PERSONAL, "devices": devices, "providers": providers})


@router.get("/agents/{agent}")
def agent_target(agent: str, network: str = Query(...), x_workspace_token: Optional[str] = Header(None),
                 authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    ws, c, err = _person(db, network, x_workspace_token, authorization)
    if err:
        return err
    member = db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == ws.id, WorkspaceMember.agent_name == agent)).scalar_one_or_none()
    from app.services.access_model import can_use_agent
    from app.services.visibility import resolve_viewer
    viewer = resolve_viewer(db, ws, x_workspace_token, authorization)
    if not member or not can_use_agent(db, str(ws.id), viewer, member):
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")   # same answer: no probing for others' agents
    node = db.get(Node, member.node_id) if member.node_id else None
    t = targets.resolve(member, node, datetime.now(timezone.utc), NODE_TIMEOUT)
    mine_ = (member.owner_email or "").strip().lower() == c["email"]
    body = _dto(t, show_device=mine_)
    body["ownedByYou"] = mine_
    body["owner"] = None if mine_ else ((member.owner_email or "").split("@")[0] or None)
    return success_response(body)
