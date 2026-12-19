# -*- coding: utf-8 -*-
"""GET /v1/muzmesh/briefing?network=  the Today briefing (see service.py). Read-only."""
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.briefing import service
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
    return success_response(service.build(db, str(ws.id)))
