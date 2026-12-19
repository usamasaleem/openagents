# -*- coding: utf-8 -*-
"""GET /v1/muzmesh/briefing?network=  the Today briefing (see service.py). Read-only."""
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Workspace
from app.muzmesh.brain.router import _ctx
from app.muzmesh.briefing import service
from app.muzmesh.usage.service import viewer_context
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(prefix="/v1/muzmesh/briefing", tags=["Briefing"])


@router.get("")
def read(network: str = Query(...), db: Session = Depends(get_db),
         x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    ws = _resolve_workspace(db, network)
    if not ws or ws.status == "deleted":
        return json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(ws, x_workspace_token, authorization):
        return json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    viewer = viewer_context(db, ws, x_workspace_token, authorization)
    email = viewer["email"] if not viewer["machine"] and viewer["role"] else None
    data = service.build(db, str(ws.id))
    data["weeklyDelivery"] = (email in (ws.settings or {}).get(service.WEEKLY_SUBSCRIBERS, {})) if email else None
    db.commit()
    return success_response(data)


class WeeklyPreference(BaseModel):
    enabled: bool
    locale: Literal["en-US", "zh-CN"] = "en-US"


@router.put("/weekly")
def weekly_preference(body: WeeklyPreference, network: str = Query(...), db: Session = Depends(get_db),
                      x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, viewer, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    if not viewer["role"]:
        return json_response(ResponseCode.FORBIDDEN, "Workspace membership is required")
    ws = db.scalar(select(Workspace).where(Workspace.id == wid).with_for_update())
    settings = ws.settings or {}
    subscribers = dict(settings.get(service.WEEKLY_SUBSCRIBERS, {}))
    email = viewer["email"]
    if body.enabled:
        now = datetime.now(timezone.utc)
        monday = (now - timedelta(days=now.weekday())).replace(hour=9, minute=0, second=0, microsecond=0)
        if now < monday:
            monday -= timedelta(days=7)
        subscribers[email] = {"week": subscribers.get(email, {}).get("week", monday.date().isoformat()),
                              "locale": body.locale}
    else:
        subscribers.pop(email, None)
    ws.settings = {**settings, service.WEEKLY_SUBSCRIBERS: subscribers}
    db.commit()
    return success_response({"enabled": body.enabled})
