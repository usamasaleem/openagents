# -*- coding: utf-8 -*-
"""
Which account each agent is answering on, and which one a person picked for it.

  GET /v1/muzmesh/accounts?network=...          {"accounts": {agent: {account, email, options, chosen, ...}}}
  PUT /v1/muzmesh/accounts/{agent}?network=...  {"email": "a@b.c"} or {"email": null} (automatic)

The connector writes accounts-<workspace>.json (what each agent uses and may
use) next to the lessons. A choice is written to account-choice-<workspace>.json
and the connector follows it on the agent's next message. Only an email the
connector listed for that agent is accepted. If the chosen account hits its
limit, the agent still falls back automatically.
"""

import json
import os
import re
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.lessons import store
from app.muzmesh.lessons.router import _authorize
from app.response import ResponseCode, json_response, success_response

router = APIRouter(prefix="/v1/muzmesh/accounts", tags=["Accounts"])

_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")
_AGENT = re.compile(r"^[A-Za-z0-9._-]{1,80}$")


def _file(workspace_id: str, prefix: str):
    base = store.folder()
    if base is None or not _ID.match(workspace_id or ""):
        return None
    return base / f"{prefix}-{workspace_id}.json"


def _load(path) -> dict:
    if path is None:
        return {}
    try:
        return dict(json.loads(path.read_text(encoding="utf-8")).get("agents", {}))
    except (OSError, ValueError, AttributeError, TypeError):
        return {}


def _read(workspace_id: str) -> dict:
    agents = _load(_file(workspace_id, "accounts"))
    choices = _load(_file(workspace_id, "account-choice"))
    clean = {}
    for name, row in agents.items():
        if isinstance(row, dict) and isinstance(row.get("account"), str):
            clean[str(name)[:80]] = {
                "account": row["account"][:40], "email": str(row.get("email", ""))[:254],
                "primary": bool(row.get("primary")),
                "since": str(row.get("since", ""))[:40], "at": str(row.get("at", ""))[:40],
                "options": [
                    {"email": str(o.get("email", ""))[:254], "label": str(o.get("label", ""))[:40]}
                    for o in (row.get("options") or []) if isinstance(o, dict)
                ][:8],
                "chosen": str(choices.get(str(name), ""))[:254],
            }
    return clean


class ChoiceRequest(BaseModel):
    email: Optional[str] = Field(default=None, max_length=254)


@router.get("")
async def list_accounts(network: str = Query(...), db: Session = Depends(get_db),
                        x_workspace_token: Optional[str] = Header(None),
                        authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    return success_response({"accounts": _read(workspace_id)})


@router.put("/{agent}")
async def choose_account(agent: str, body: ChoiceRequest, network: str = Query(...), db: Session = Depends(get_db),
                         x_workspace_token: Optional[str] = Header(None),
                         authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    path = _file(workspace_id, "account-choice")
    if path is None or not _AGENT.match(agent):
        return json_response(ResponseCode.BAD_REQUEST, "Accounts are not set up for this agent")
    choices = _load(path)
    email = (body.email or "").strip().lower()
    if email:
        row = _read(workspace_id).get(agent)
        if not row or email not in {o["email"].lower() for o in row["options"]}:
            return json_response(ResponseCode.NOT_FOUND, "That account is not available to this agent")
        choices[agent] = email
    else:
        choices.pop(agent, None)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"agents": choices}), encoding="utf-8")
    os.chmod(temp, 0o600)
    os.replace(temp, path)
    return success_response({"email": email or None})
