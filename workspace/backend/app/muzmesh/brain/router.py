# -*- coding: utf-8 -*-
"""
Company brain (see store.py): profile, goals and recommendations.

  GET    /v1/muzmesh/brain?network=                      everything (people and agents)
  PUT    /v1/muzmesh/brain/profile?network=              people only
  POST   /v1/muzmesh/brain/goals?network=                people only
  PUT    /v1/muzmesh/brain/goals/{id}?network=           people only
  DELETE /v1/muzmesh/brain/goals/{id}?network=           people only
  POST   /v1/muzmesh/brain/recommendations?network=      agents and people
  POST   /v1/muzmesh/brain/recommendations/{id}/decide   people only

Agents may only propose. Deciding needs a signed-in person, so an agent (or a
page it read) can never approve its own recommendation.
"""

from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.brain import store
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(prefix="/v1/muzmesh/brain", tags=["Company brain"])


def _ctx(db: Session, network: str, token, authorization, *, person: bool):
    ws = _resolve_workspace(db, network)
    if not ws or ws.status == "deleted":
        return None, None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(ws, token, authorization):
        return None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    from app.muzmesh.usage.service import viewer_context
    c = viewer_context(db, ws, token, authorization)
    db.commit()
    if person and (c["machine"] or not c["email"]):
        return None, None, json_response(ResponseCode.FORBIDDEN, "Only a signed-in person can change this")
    return str(ws.id), c, None


def _problem(problem: str):
    code = ResponseCode.NOT_FOUND if "not found" in problem else ResponseCode.BAD_REQUEST
    return json_response(code, problem)


class ProfileBody(BaseModel):
    summary: Optional[str] = Field(default="", max_length=2000)
    offer: Optional[str] = Field(default="", max_length=2000)
    pricing: Optional[str] = Field(default="", max_length=2000)
    capacity: Optional[str] = Field(default="", max_length=2000)
    idealClient: Optional[str] = Field(default="", max_length=2000)
    markets: Optional[str] = Field(default="", max_length=2000)
    strengths: Optional[str] = Field(default="", max_length=2000)
    weaknesses: Optional[str] = Field(default="", max_length=2000)
    competitors: Optional[str] = Field(default="", max_length=2000)
    notes: Optional[str] = Field(default="", max_length=2000)


class GoalBody(BaseModel):
    title: Optional[str] = Field(default=None, max_length=400)
    why: Optional[str] = Field(default=None, max_length=2000)
    target: Optional[float] = None
    unit: Optional[str] = Field(default=None, max_length=100)
    progress: Optional[float] = None
    deadline: Optional[str] = Field(default=None, max_length=20)
    department: Optional[str] = Field(default=None, max_length=30)
    status: Optional[str] = Field(default=None, max_length=20)
    autonomy: Optional[str] = Field(default=None, max_length=20)


class RecBody(BaseModel):
    title: str = Field(max_length=400)
    why: str = Field(max_length=3000)
    nextAction: str = Field(max_length=2000)
    department: Optional[str] = Field(default=None, max_length=30)
    evidence: list = Field(default_factory=list, max_length=12)
    value: Optional[str] = Field(default="", max_length=1000)
    urgency: Optional[str] = Field(default=None, max_length=20)
    confidence: Optional[str] = Field(default=None, max_length=20)
    uncertainties: Optional[str] = Field(default="", max_length=1500)
    goalId: Optional[str] = Field(default=None, max_length=80)
    agent: Optional[str] = Field(default=None, max_length=80)


class DecideBody(BaseModel):
    action: str = Field(max_length=20)
    note: Optional[str] = Field(default="", max_length=1500)
    taskId: Optional[str] = Field(default=None, max_length=120)
    days: Optional[int] = None


@router.get("")
def read(network: str = Query(...), db: Session = Depends(get_db),
         x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, c, err = _ctx(db, network, x_workspace_token, authorization, person=False)
    if err:
        return err
    data = store.load(wid)
    return success_response({
        "enabled": store.folder() is not None,
        "canDecide": not (c["machine"] or not c["email"]),
        "profile": data["profile"], "goals": data["goals"],
        "recommendations": store.rank(store.recommendations(wid)),
    })


@router.put("/profile")
def put_profile(body: ProfileBody, network: str = Query(...), db: Session = Depends(get_db),
                x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, c, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    profile, problem = store.set_profile(wid, body.model_dump(), c["email"])
    return _problem(problem) if problem else success_response({"profile": profile})


@router.post("/goals")
def add_goal(body: GoalBody, network: str = Query(...), db: Session = Depends(get_db),
             x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, c, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    goal, problem = store.add_goal(wid, body.model_dump(exclude_none=True), c["email"])
    return _problem(problem) if problem else success_response({"goal": goal})


@router.put("/goals/{goal_id}")
def edit_goal(goal_id: str, body: GoalBody, network: str = Query(...), db: Session = Depends(get_db),
              x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, _, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    goal, problem = store.update_goal(wid, goal_id, body.model_dump(exclude_none=True))
    return _problem(problem) if problem else success_response({"goal": goal})


@router.delete("/goals/{goal_id}")
def delete_goal(goal_id: str, network: str = Query(...), db: Session = Depends(get_db),
                x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, _, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    if not store.remove_goal(wid, goal_id):
        return json_response(ResponseCode.NOT_FOUND, "Goal not found")
    return success_response({"ok": True})


@router.post("/recommendations")
def propose(body: RecBody, network: str = Query(...), db: Session = Depends(get_db),
            x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, c, err = _ctx(db, network, x_workspace_token, authorization, person=False)
    if err:
        return err
    person = not (c["machine"] or not c["email"])
    by = c["email"] if person else (body.agent or "agent")
    rec, problem = store.propose(wid, body.model_dump(), "person" if person else "agent", by)
    return _problem(problem) if problem else success_response({"recommendation": rec})


@router.post("/recommendations/{rec_id}/decide")
def decide(rec_id: str, body: DecideBody, network: str = Query(...), db: Session = Depends(get_db),
           x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    wid, c, err = _ctx(db, network, x_workspace_token, authorization, person=True)
    if err:
        return err
    rec, problem = store.decide(wid, rec_id, body.action, c["email"], body.note or "", body.taskId, body.days or 3)
    return _problem(problem) if problem else success_response({"recommendation": rec})
