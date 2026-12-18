# -*- coding: utf-8 -*-
"""
Operations (Phase 15): error reports, usage metrics and message retention.

  POST /v1/muzmesh/ops/errors?network=          a member's browser reports an error
  GET  /v1/muzmesh/ops/errors?network=          admins: this workspace's errors (+ server errors for owners)
  GET  /v1/muzmesh/ops/metrics?network=&days=   admins: messages, runs and skips per day (counted, not estimated)
  GET  /v1/muzmesh/ops/retention?network=       admins: the policy and how many messages it would remove now
  PUT  /v1/muzmesh/ops/retention?network=       signed-in admins: set days (>= 30) or null = keep forever
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.ops import service
from app.muzmesh.ops.models import ErrorReport, RetentionPolicy
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(prefix="/v1/muzmesh/ops", tags=["Muzmesh ops"])


def _ctx(db, network, token, authorization):
    ws = _resolve_workspace(db, network)
    if not ws or ws.status == "deleted":
        return None, None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(ws, token, authorization):
        return None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    from app.muzmesh.usage.service import viewer_context
    return ws, viewer_context(db, ws, token, authorization), None


def _admin(c) -> bool:
    return bool(c["is_admin"])


class BrowserError(BaseModel):
    kind: str = Field("Error", max_length=120)
    message: str = Field(..., max_length=2000)
    stack: Optional[str] = Field(None, max_length=8000)
    path: Optional[str] = Field(None, max_length=4000)


@router.post("/errors")
def report_error(body: BrowserError, network: str = Query(...), db: Session = Depends(get_db),
                 x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization)
    if err:
        return err
    if not service.enabled():
        return success_response({"stored": False})
    service.record_error(db, source="browser", kind=body.kind, message=body.message, stack=body.stack,
                         path=body.path, workspace_id=ws.id, rid=service.request_id.get())
    return success_response({"stored": True})


def _err_dto(r: ErrorReport) -> dict:
    return {"id": r.id, "source": r.source, "kind": r.kind, "message": r.message, "stack": r.stack,
            "path": r.path, "requestId": r.request_id, "count": r.count,
            "firstAt": r.first_at.isoformat() if r.first_at else None,
            "lastAt": r.last_at.isoformat() if r.last_at else None}


@router.get("/errors")
def list_errors(network: str = Query(...), limit: int = Query(50, ge=1, le=200), db: Session = Depends(get_db),
                x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization)
    if err:
        return err
    if not _admin(c):
        return json_response(ResponseCode.FORBIDDEN, "Only admins can see error reports")
    # Server errors aren't tied to a workspace; only a signed-in owner sees them.
    cond = ErrorReport.workspace_id == ws.id
    if c.get("role") == "owner":
        cond = or_(cond, ErrorReport.workspace_id.is_(None))
    rows = db.execute(select(ErrorReport).where(cond).order_by(ErrorReport.last_at.desc()).limit(limit)).scalars().all()
    return success_response({"errors": [_err_dto(r) for r in rows]})


@router.get("/metrics")
def get_metrics(network: str = Query(...), days: int = Query(14, ge=1, le=90), db: Session = Depends(get_db),
                x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization)
    if err:
        return err
    if not _admin(c):
        return json_response(ResponseCode.FORBIDDEN, "Only admins can see workspace metrics")
    return success_response(service.metrics(db, ws.id, days))


def _policy_dto(db, ws_id, p: Optional[RetentionPolicy]) -> dict:
    days = p.message_days if p else None
    return {"messageDays": days, "minDays": service.MIN_DAYS,
            "wouldDelete": service.count_expired(db, ws_id, days) if days else 0,
            "updatedBy": p.updated_by if p else None,
            "lastRunAt": p.last_run_at.isoformat() if p and p.last_run_at else None,
            "lastDeleted": p.last_deleted if p else None}


@router.get("/retention")
def get_retention(network: str = Query(...), preview: Optional[int] = Query(None, ge=1), db: Session = Depends(get_db),
                  x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization)
    if err:
        return err
    if not _admin(c):
        return json_response(ResponseCode.FORBIDDEN, "Only admins can see retention")
    out = _policy_dto(db, ws.id, db.get(RetentionPolicy, ws.id))
    if preview:
        out["previewDays"] = max(preview, service.MIN_DAYS)
        out["previewDelete"] = service.count_expired(db, ws.id, out["previewDays"])
    return success_response(out)


class RetentionIn(BaseModel):
    messageDays: Optional[int] = Field(None, ge=service.MIN_DAYS, le=3650)


@router.put("/retention")
def set_retention(body: RetentionIn, network: str = Query(...), db: Session = Depends(get_db),
                  x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    ws, c, err = _ctx(db, network, x_workspace_token, authorization)
    if err:
        return err
    if c["machine"] or not c["email"] or not _admin(c):
        return json_response(ResponseCode.FORBIDDEN, "Only a signed-in admin can change retention")
    p = db.get(RetentionPolicy, ws.id) or RetentionPolicy(workspace_id=ws.id)
    p.message_days, p.updated_by, p.updated_at = body.messageDays, c["email"], service.now()
    db.add(p)
    db.commit()
    return success_response(_policy_dto(db, ws.id, p))
