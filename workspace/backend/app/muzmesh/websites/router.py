# -*- coding: utf-8 -*-
"""
Websites the workspace looks after (see store.py and status.py).

  GET    /v1/muzmesh/websites?network=...              list (people and agents)
  GET    /v1/muzmesh/websites/{id}/status?network=...  up/down + recent changes
  POST   /v1/muzmesh/websites?network=...              add (people only)
  PUT    /v1/muzmesh/websites/{id}?network=...         edit (people only)
  DELETE /v1/muzmesh/websites/{id}?network=...         remove (people only)
"""

import asyncio
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.websites import status, store
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(prefix="/v1/muzmesh/websites", tags=["Websites"])


def _authorize(db: Session, network: str, token: Optional[str], authorization: Optional[str]):
    workspace = _resolve_workspace(db, network)
    if not workspace or workspace.status == "deleted":
        return None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(workspace, token, authorization):
        return None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    workspace_id = str(workspace.id)
    db.commit()
    return workspace_id, None


def _people_only(authorization: Optional[str]):
    if not (authorization or "").strip():
        return json_response(ResponseCode.FORBIDDEN, "Only people can change websites")
    return None


class SiteRequest(BaseModel):
    name: str = Field(max_length=200)
    liveUrl: str = Field(max_length=400)
    testUrl: Optional[str] = Field(default=None, max_length=400)
    repo: Optional[str] = Field(default=None, max_length=200)
    owner: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = Field(default=None, max_length=1000)


@router.get("")
async def list_sites(network: str = Query(...), db: Session = Depends(get_db),
                     x_workspace_token: Optional[str] = Header(None),
                     authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    return success_response({"sites": store.load(workspace_id), "enabled": store.folder() is not None,
                             "canEdit": not _people_only(authorization)})


@router.get("/{site_id}/status")
async def site_status(site_id: str, network: str = Query(...), db: Session = Depends(get_db),
                      x_workspace_token: Optional[str] = Header(None),
                      authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    site = next((s for s in store.load(workspace_id) if s["id"] == site_id), None)
    if not site:
        return json_response(ResponseCode.NOT_FOUND, "Website not found")
    live, test, changes = await asyncio.gather(
        status.check(site.get("liveUrl")), status.check(site.get("testUrl")), status.changes(site.get("repo")))
    return success_response({"live": live, "test": test, "changes": changes})


@router.post("")
async def add_site(body: SiteRequest, network: str = Query(...), db: Session = Depends(get_db),
                   x_workspace_token: Optional[str] = Header(None),
                   authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    if refused := _people_only(authorization):
        return refused
    site, problem = store.add(workspace_id, body.model_dump())
    if problem:
        return json_response(ResponseCode.BAD_REQUEST, problem)
    return success_response({"site": site})


@router.put("/{site_id}")
async def edit_site(site_id: str, body: SiteRequest, network: str = Query(...), db: Session = Depends(get_db),
                    x_workspace_token: Optional[str] = Header(None),
                    authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    if refused := _people_only(authorization):
        return refused
    site, problem = store.update(workspace_id, site_id, body.model_dump())
    if problem:
        return json_response(ResponseCode.NOT_FOUND if "not found" in problem else ResponseCode.BAD_REQUEST, problem)
    return success_response({"site": site})


@router.delete("/{site_id}")
async def delete_site(site_id: str, network: str = Query(...), db: Session = Depends(get_db),
                      x_workspace_token: Optional[str] = Header(None),
                      authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    if refused := _people_only(authorization):
        return refused
    if not store.remove(workspace_id, site_id):
        return json_response(ResponseCode.NOT_FOUND, "Website not found")
    return success_response({"ok": True})
