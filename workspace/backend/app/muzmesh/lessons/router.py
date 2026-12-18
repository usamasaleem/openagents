# -*- coding: utf-8 -*-
"""
Lessons: what agents learned (see store.py), and what a person adds or removes.

  GET    /v1/muzmesh/lessons?network=...                list (people: all; agents: approved only)
  POST   /v1/muzmesh/lessons?network=...                propose (becomes `pending`)
  POST   /v1/muzmesh/lessons/{id}/approve|reject        people only
  DELETE /v1/muzmesh/lessons/{id}?network=...           people only

Agents authenticate with the workspace token and can only propose through this
API. Approving here needs a signed-in person; a person's own lesson applies at
once.
"""

from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.lessons import store
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(prefix="/v1/muzmesh/lessons", tags=["Lessons"])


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
        return json_response(ResponseCode.FORBIDDEN, "Only people can decide on lessons")
    return None


class ProposeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    agent: Optional[str] = Field(default=None, max_length=80)
    source: str = Field(default="agent", max_length=20)


@router.get("")
async def list_lessons(network: str = Query(...), db: Session = Depends(get_db),
                       x_workspace_token: Optional[str] = Header(None),
                       authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    items = store.load(workspace_id)
    waiting = sum(1 for i in items if i["status"] == "pending")
    can_decide = not _people_only(authorization)
    if not can_decide:
        items = [i for i in items if i["status"] == "approved"]
    return success_response({"lessons": items, "enabled": store.folder() is not None,
                             "canDecide": can_decide, "waiting": waiting})


@router.post("")
async def propose(body: ProposeRequest, network: str = Query(...), db: Session = Depends(get_db),
                  x_workspace_token: Optional[str] = Header(None),
                  authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    person = not _people_only(authorization)
    lesson, problem = store.propose(workspace_id, body.text, body.agent, "person" if person else "agent")
    if not problem and person and lesson["status"] != "approved":
        lesson, problem = store.decide(workspace_id, lesson["id"], "approved")
    if problem:
        return json_response(ResponseCode.BAD_REQUEST, problem)
    return success_response({"lesson": lesson})


def _decide(status: str):
    async def handler(lesson_id: str, network: str = Query(...), db: Session = Depends(get_db),
                      x_workspace_token: Optional[str] = Header(None),
                      authorization: Optional[str] = Header(None)):
        workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
        if error:
            return error
        if refused := _people_only(authorization):
            return refused
        lesson, problem = store.decide(workspace_id, lesson_id, status)
        if problem:
            return json_response(ResponseCode.NOT_FOUND if "not found" in problem else ResponseCode.BAD_REQUEST, problem)
        return success_response({"lesson": lesson})
    return handler


router.add_api_route("/{lesson_id}/approve", _decide("approved"), methods=["POST"])
router.add_api_route("/{lesson_id}/reject", _decide("rejected"), methods=["POST"])


@router.delete("/{lesson_id}")
async def delete_lesson(lesson_id: str, network: str = Query(...), db: Session = Depends(get_db),
                        x_workspace_token: Optional[str] = Header(None),
                        authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    if refused := _people_only(authorization):
        return refused
    if not store.remove(workspace_id, lesson_id):
        return json_response(ResponseCode.NOT_FOUND, "Lesson not found")
    return success_response({"ok": True})
