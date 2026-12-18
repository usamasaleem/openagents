# -*- coding: utf-8 -*-
"""
Which account each agent is answering on (main or a backup), for its settings.

  GET /v1/muzmesh/accounts?network=...   {"accounts": {agent: {account, primary, since, at}}}

The connector writes accounts-<workspace>.json next to the lessons; this only
reads it. The email is the account's sign-in address; "main" or "backup N" says which slot it is.
"""

import json
import re
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.lessons import store
from app.muzmesh.lessons.router import _authorize
from app.response import success_response

router = APIRouter(prefix="/v1/muzmesh/accounts", tags=["Accounts"])

_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")


def _read(workspace_id: str) -> dict:
    base = store.folder()
    if base is None or not _ID.match(workspace_id or ""):
        return {}
    try:
        agents = json.loads((base / f"accounts-{workspace_id}.json").read_text(encoding="utf-8")).get("agents", {})
    except (OSError, ValueError, AttributeError, TypeError):
        return {}
    clean = {}
    for name, row in dict(agents).items():
        if isinstance(row, dict) and isinstance(row.get("account"), str):
            clean[str(name)[:80]] = {
                "account": row["account"][:40], "email": str(row.get("email", ""))[:254], "primary": bool(row.get("primary")),
                "since": str(row.get("since", ""))[:40], "at": str(row.get("at", ""))[:40],
            }
    return clean


@router.get("")
async def list_accounts(network: str = Query(...), db: Session = Depends(get_db),
                        x_workspace_token: Optional[str] = Header(None),
                        authorization: Optional[str] = Header(None)):
    workspace_id, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    return success_response({"accounts": _read(workspace_id)})
