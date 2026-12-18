# -*- coding: utf-8 -*-
"""
Standing jobs for agents, picked from a fixed list (catalog.json, adapted from
https://github.com/cobusgreyling/grok-bot-templates, MIT, see LICENSE.catalog).

  GET /v1/muzmesh/jobs?network=...            the list, and who has which job
  PUT /v1/muzmesh/jobs/{agent}?network=...    {"job": id} or {"job": null}

The chosen job's text is written next to the lessons (MUZMESH_LESSONS_DIR) and
the connector adds it to that agent's prompt. Only a catalog id is accepted, so
this API cannot put free text into a prompt.
"""

import json
import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.lessons import store
from app.muzmesh.lessons.router import _authorize
from app.response import ResponseCode, json_response, success_response

router = APIRouter(prefix="/v1/muzmesh/jobs", tags=["Jobs"])

_AGENT = re.compile(r"^[A-Za-z0-9._-]{1,80}$")
_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")


@lru_cache(maxsize=1)
def catalog() -> list[dict]:
    return json.loads((Path(__file__).parent / "catalog.json").read_text(encoding="utf-8"))["jobs"]


def _path(workspace_id: str) -> Optional[Path]:
    base = store.folder()
    if base is None or not _ID.match(workspace_id or ""):
        return None
    return base / f"jobs-{workspace_id}.json"


def assigned(workspace_id: str) -> dict:
    path = _path(workspace_id)
    if path is None:
        return {}
    try:
        return dict(json.loads(path.read_text(encoding="utf-8")).get("agents", {}))
    except (OSError, ValueError, AttributeError, TypeError):
        return {}


class JobRequest(BaseModel):
    job: Optional[str] = Field(default=None, max_length=64)


@router.get("")
async def list_jobs(network: str = Query(...), db: Session = Depends(get_db),
                    x_workspace_token: Optional[str] = Header(None),
                    authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    mine = {agent: job.get("id") for agent, job in assigned(workspace_id).items()}
    return success_response({"jobs": catalog(), "assigned": mine, "enabled": store.folder() is not None})


@router.put("/{agent}")
async def set_job(agent: str, body: JobRequest, network: str = Query(...), db: Session = Depends(get_db),
                  x_workspace_token: Optional[str] = Header(None),
                  authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    path = _path(workspace_id)
    if path is None:
        return json_response(ResponseCode.BAD_REQUEST, "Jobs are not set up on this server")
    if not _AGENT.match(agent):
        return json_response(ResponseCode.BAD_REQUEST, "Unknown agent")
    job = next((j for j in catalog() if j["id"] == body.job), None) if body.job else None
    if body.job and job is None:
        return json_response(ResponseCode.NOT_FOUND, "Job not found")
    agents = assigned(workspace_id)
    if job:
        agents[agent] = job
    else:
        agents.pop(agent, None)
    if len(agents) > 200:
        return json_response(ResponseCode.BAD_REQUEST, "Too many agents have jobs")
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"agents": agents}, ensure_ascii=False), encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, path)
    return success_response({"job": body.job})
