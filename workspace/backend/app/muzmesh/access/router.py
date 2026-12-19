# -*- coding: utf-8 -*-
"""POST /v1/muzmesh/auth/cloudflare: trade a Cloudflare Access login for a workspace session.

The response has the same shape as POST /v1/auth/session, so the existing
frontend session storage, renewal (/v1/auth/session/renew) and the backend's
identity checks work unchanged. Members, roles and email invites then behave as
they do for any signed-in person.
"""
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Header, Request

from app.firebase_auth import mint_workspace_session, workspace_session_enabled
from app.muzmesh.access import cloudflare
from app.response import ResponseCode, json_response, success_response

router = APIRouter(prefix="/v1/muzmesh/auth", tags=["Muzmesh"])


@router.get("/cloudflare/status")
def status():
    return success_response({"enabled": cloudflare.enabled() and workspace_session_enabled()})


@router.post("/cloudflare")
def create_session(request: Request, cf_access_jwt_assertion: Optional[str] = Header(None)):
    if not (cloudflare.enabled() and workspace_session_enabled()):
        return json_response(ResponseCode.NOT_FOUND, "Cloudflare sign-in is not enabled", status_code=404)
    token = cf_access_jwt_assertion or request.cookies.get("CF_Authorization") or ""
    who = cloudflare.verify(token)
    if not who:
        return json_response(ResponseCode.UNAUTHORIZED, "Sign-in was not accepted", status_code=401)
    session, exp = mint_workspace_session({**who, "email_verified": True})
    return success_response({
        "session_token": session,
        "expires_at": datetime.fromtimestamp(exp, tz=timezone.utc).isoformat(),
        "email": who["email"],
        "display_name": who.get("display_name"),
    })
