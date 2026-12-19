# -*- coding: utf-8 -*-
"""Read and save the chain of command. Signed-in members and above may save it;
machine and agent credentials may only read it (alignment decision D6)."""
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from app.access import role_at_least
from app.database import get_db
from app.response import success_response
from app.routers.sharing import _load
from . import store
from .roles import role_for

router = APIRouter(prefix="/v1/muzmesh/org", tags=["Org"])


class UnitIn(BaseModel):
    name: str = Field(max_length=80)
    manager: str | None = Field(default=None, max_length=120)
    boss: str | None = Field(default=None, max_length=200)
    boss_name: str | None = Field(default=None, max_length=120)
    team: list[str] = Field(default_factory=list, max_length=50)


class OrgIn(BaseModel):
    network: str
    units: dict[str, UnitIn] = Field(max_length=30)
    # The revision this edit was based on. A stale one is refused (409) so a
    # second browser can't silently undo someone else's change. Omit to overwrite.
    revision: int | None = None


def ctx_for(db, network, token, authorization):
    ctx, err = _load(db, network, token, authorization)
    if err:
        raise HTTPException(403)
    return ctx


@router.get("")
def read(network: str, db=Depends(get_db), x_workspace_token: str | None = Header(None), authorization: str | None = Header(None)):
    ctx = ctx_for(db, network, x_workspace_token, authorization)
    units = store.load(db, ctx.wid)
    agents = {n for u in units.values() for n in [u.get("manager"), *(u.get("team") or [])] if n}
    return success_response({"units": units, "revision": store.revision(db, ctx.wid),
                             "roles": {a: role_for(units, a) for a in sorted(agents)}})


@router.put("")
def write(body: OrgIn, db=Depends(get_db), x_workspace_token: str | None = Header(None), authorization: str | None = Header(None)):
    ctx = ctx_for(db, body.network, x_workspace_token, authorization)
    # D6: a bot or a bare workspace token must not rewrite who reports to whom.
    if ctx.viewer.kind in ("machine", "agent"):
        raise HTTPException(403, "Sign in to change the chain of command")
    if not role_at_least(ctx.role, "member"):
        raise HTTPException(403)
    seen: set[str] = set()
    for unit in body.units.values():
        if unit.manager and unit.manager not in unit.team:
            raise HTTPException(400, "The manager must be in its department")
        if seen & set(unit.team):
            raise HTTPException(400, "A bot can be in one department only")
        seen |= set(unit.team)
    current = store.revision(db, ctx.wid)
    if body.revision is not None and body.revision != current:
        raise HTTPException(409, "Departments changed since you loaded them")
    actor = f"human:{ctx.viewer.email}"
    units = {k: v.model_dump() for k, v in body.units.items()}
    rev = store.save(db, ctx.wid, units, actor)
    db.commit()
    return success_response({"units": units, "revision": rev})
