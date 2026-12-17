# -*- coding: utf-8 -*-
"""
AI usage & model monitoring.

Read endpoints are visibility-filtered server-side: a personal account is
visible only to its owner (unless shared), shared/workspace accounts to the
workspace, and admin monitoring shows only workspace-shared accounts. No
endpoint returns API keys, tokens, session credentials or raw provider ids.

  GET    /v1/usage/overview?network=...        dashboard payload (accounts + activity)
  GET    /v1/usage/accounts?network=...        visible account cards
  GET    /v1/usage/accounts/{id}?network=...   account detail + history
  PATCH  /v1/usage/accounts/{id}               owner updates visibility / label
  POST   /v1/usage/refresh                     refresh server keys + ping devices
  GET    /v1/usage/widget?network=...          compact widget (optional agent)
  GET    /v1/usage/agents/{agent}/summary      inline agent widget
  GET    /v1/usage/notification-prefs          per-person usage notification prefs
  PUT    /v1/usage/notification-prefs
  GET    /v1/usage/admin/monitoring            shared-account admin view
  POST   /v1/usage/ingest                      connector snapshots/events (node token)
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Header, Path, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access import resolve_machine_token
from app.database import get_db
from app.models import (
    Node,
    NodeCommand,
    Workspace,
    WorkspaceMember,
)
from app.muzmesh.usage.models import (
    UsageAccount,
)
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access
from app.muzmesh.usage.aggregate import (
    build_account_detail,
    build_admin_monitoring,
    build_headroom,
    build_overview,
    build_widget,
)
from app.muzmesh.usage.alerts import evaluate_alerts, get_prefs, save_prefs
from app.muzmesh.usage.contracts import VISIBILITIES, clean_label, iso
from app.muzmesh.usage.service import (
    can_manage_account,
    can_view_account,
    ingest_connector_payload,
    norm_email,
    refresh_server_accounts,
    serialize_accounts_for_workspace,
    sync_model_access_accounts,
    viewer_context,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/usage", tags=["Usage monitoring"])


def _authorize(db: Session, network: str, x_workspace_token: Optional[str], authorization: Optional[str]):
    workspace = _resolve_workspace(db, network)
    if not workspace or workspace.status == "deleted":
        return None, None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(workspace, x_workspace_token, authorization):
        return None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    ctx = viewer_context(db, workspace, x_workspace_token, authorization)
    return workspace, ctx, None


def _get_account(db: Session, workspace: Workspace, account_id: str) -> Optional[UsageAccount]:
    row = db.get(UsageAccount, account_id)
    if row is None or str(row.workspace_id) != str(workspace.id):
        return None
    return row


class AccountUpdateBody(BaseModel):
    network: Optional[str] = None
    visibility: Optional[str] = None
    label: Optional[str] = None


class VisibilityBody(BaseModel):
    network: Optional[str] = None
    visibility: str


class RefreshBody(BaseModel):
    network: Optional[str] = None
    provider: Optional[str] = None
    accountId: Optional[str] = None


class PrefsBody(BaseModel):
    network: Optional[str] = None
    prefs: dict = {}


def _maybe_sync_server_accounts(db: Session, workspace: Workspace) -> None:
    try:
        sync_model_access_accounts(db, workspace)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("could not sync model access usage accounts")


# ---------------------------------------------------------------------------
# Overview / accounts / detail
# ---------------------------------------------------------------------------

@router.get("/overview")
def usage_overview(
    network: str = Query(...),
    range: str = Query("30d"),
    days: Optional[int] = Query(None, ge=1, le=3650),
    granularity: Optional[str] = Query(None),
    provider: Optional[str] = Query(None),
    account_id: Optional[str] = Query(None),
    account: Optional[str] = Query(None),
    agent: Optional[str] = Query(None),
    project: Optional[str] = Query(None),
    source: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    _maybe_sync_server_accounts(db, workspace)
    data = build_overview(
        db, workspace, ctx,
        range_key=range, days=days, provider=provider,
        account_id=account_id or account, agent=agent, project=project,
        source=source, granularity=granularity,
    )
    return success_response(data)


@router.get("/accounts")
def usage_accounts(
    network: str = Query(...),
    provider: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    _maybe_sync_server_accounts(db, workspace)
    return success_response({
        "accounts": serialize_accounts_for_workspace(db, workspace, ctx, provider=provider),
    })


@router.get("/accounts/{account_id}")
def usage_account_detail(
    account_id: str = Path(...),
    network: str = Query(...),
    range: str = Query("30d"),
    days: Optional[int] = Query(None, ge=1, le=3650),
    granularity: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    account = _get_account(db, workspace, account_id)
    if account is None or not can_view_account(account, ctx):
        return json_response(ResponseCode.NOT_FOUND, "Usage account not found")
    data = build_account_detail(
        db, workspace, ctx, account, range_key=range, days=days, granularity=granularity
    )
    return success_response(data)


def _update_account_impl(db: Session, workspace: Workspace, ctx: dict, account_id: str,
                         visibility: Optional[str], label: Optional[str]):
    account = _get_account(db, workspace, account_id)
    if account is None or not can_view_account(account, ctx):
        return json_response(ResponseCode.NOT_FOUND, "Usage account not found")
    if not can_manage_account(account, ctx):
        return json_response(ResponseCode.FORBIDDEN, "Only the account owner or a workspace admin can change this account")
    if visibility is not None:
        if visibility not in VISIBILITIES:
            return json_response(ResponseCode.BAD_REQUEST, "Invalid visibility")
        # A private personal account stays private unless its owner shares it.
        if (account.visibility or "private") == "private" and visibility != "private" and not (
            ctx.get("email") and norm_email(account.owner_email) == ctx.get("email")
        ):
            return json_response(ResponseCode.FORBIDDEN, "Only the account owner can share a private account")
        account.visibility = visibility
    if label is not None:
        account.label = clean_label(label, 80)
    account.updated_at = datetime.now(timezone.utc)
    db.commit()
    cards = serialize_accounts_for_workspace(db, workspace, ctx, account_ids=[account.id])
    return success_response({"account": cards[0] if cards else None})


@router.patch("/accounts/{account_id}")
def usage_account_update(
    account_id: str = Path(...),
    body: AccountUpdateBody = Body(...),
    network: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    resolved_network = body.network or network
    if not resolved_network:
        return json_response(ResponseCode.BAD_REQUEST, "Missing network")
    workspace, ctx, err = _authorize(db, resolved_network, x_workspace_token, authorization)
    if err is not None:
        return err
    return _update_account_impl(db, workspace, ctx, account_id, body.visibility, body.label)


@router.post("/accounts/{account_id}/visibility")
def usage_account_visibility(
    account_id: str = Path(...),
    body: VisibilityBody = Body(...),
    network: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    resolved_network = body.network or network
    if not resolved_network:
        return json_response(ResponseCode.BAD_REQUEST, "Missing network")
    workspace, ctx, err = _authorize(db, resolved_network, x_workspace_token, authorization)
    if err is not None:
        return err
    return _update_account_impl(db, workspace, ctx, account_id, body.visibility, None)


# ---------------------------------------------------------------------------
# Manual refresh
# ---------------------------------------------------------------------------

@router.post("/refresh")
async def usage_refresh(
    body: RefreshBody = Body(...),
    network: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    resolved_network = body.network or network
    if not resolved_network:
        return json_response(ResponseCode.BAD_REQUEST, "Missing network")
    workspace, ctx, err = _authorize(db, resolved_network, x_workspace_token, authorization)
    if err is not None:
        return err

    refreshed_ids: list[str] = []
    try:
        rows = await refresh_server_accounts(
            db, workspace, provider=body.provider,
            account_ids=[body.accountId] if body.accountId else None,
        )
        refreshed_ids = [r.id for r in rows]
        evaluate_alerts(db, workspace, rows)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("usage refresh failed")
        return json_response(ResponseCode.INTERNAL_ERROR, "Refresh failed")

    # Ask the caller's connected devices to collect fresh provider/CLI state.
    nodes = db.execute(select(Node).where(Node.workspace_id == str(workspace.id))).scalars().all()
    if ctx.get("email"):
        nodes = [n for n in nodes if norm_email(n.owner_email) == ctx.get("email")]
    elif not ctx.get("machine"):
        nodes = []
    requested: list[str] = []
    for node in nodes:
        cmd = NodeCommand(
            workspace_id=workspace.id,
            node_id=node.id,
            action="usage_refresh",
            command={},
            created_by=ctx.get("email") or "machine",
        )
        db.add(cmd)
        requested.append(str(node.id))
    db.commit()

    return success_response({
        "serverAccountsRefreshed": len(refreshed_ids),
        "devicesRequested": len(requested),
        "deviceIds": requested,
        "refreshedAt": iso(datetime.now(timezone.utc)),
    })


# ---------------------------------------------------------------------------
# Inline widgets
# ---------------------------------------------------------------------------

@router.get("/widget")
def usage_widget(
    network: str = Query(...),
    agent: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    return success_response(build_widget(db, workspace, ctx, agent=agent))


@router.get("/headroom")
def usage_headroom(
    network: str = Query(...),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    """Per-agent subscription headroom for the composer's "best available" pick."""
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    return success_response(build_headroom(db, workspace, ctx))


@router.get("/agents/{agent}/summary")
def usage_agent_summary(
    agent: str = Path(...),
    network: str = Query(...),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    member = db.execute(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == str(workspace.id),
            WorkspaceMember.agent_name == agent,
        )
    ).scalar_one_or_none()
    if member is None:
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    try:
        from app.services.visibility import can_use_agent, resolve_viewer
        viewer = resolve_viewer(db, workspace, x_workspace_token, authorization)
        if not can_use_agent(db, str(workspace.id), viewer, member):
            return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    except Exception:
        logger.debug("agent visibility check failed for usage summary", exc_info=True)
    data = build_widget(db, workspace, ctx, agent=agent)
    data["agentName"] = agent
    return success_response(data)


# ---------------------------------------------------------------------------
# Notification prefs
# ---------------------------------------------------------------------------

@router.get("/notification-prefs")
def usage_notification_prefs_get(
    network: str = Query(...),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    email = ctx.get("email")
    if not email:
        from app.muzmesh.usage.alerts import normalize_prefs
        return success_response({"prefs": normalize_prefs(None), "persisted": False})
    prefs = get_prefs(db, str(workspace.id), email)
    return success_response({"prefs": prefs, "persisted": True})


@router.put("/notification-prefs")
def usage_notification_prefs_put(
    body: PrefsBody = Body(...),
    network: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    resolved_network = body.network or network
    if not resolved_network:
        return json_response(ResponseCode.BAD_REQUEST, "Missing network")
    workspace, ctx, err = _authorize(db, resolved_network, x_workspace_token, authorization)
    if err is not None:
        return err
    email = ctx.get("email")
    if not email:
        return json_response(ResponseCode.FORBIDDEN, "Sign in to save notification preferences")
    prefs = save_prefs(db, str(workspace.id), email, body.prefs)
    db.commit()
    return success_response({"prefs": prefs, "persisted": True, "updatedAt": iso(datetime.now(timezone.utc))})


# ---------------------------------------------------------------------------
# Admin monitoring (shared accounts only)
# ---------------------------------------------------------------------------

@router.get("/admin/monitoring")
def usage_admin_monitoring(
    network: str = Query(...),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
    authorization: Optional[str] = Header(None),
):
    workspace, ctx, err = _authorize(db, network, x_workspace_token, authorization)
    if err is not None:
        return err
    if not ctx.get("is_admin"):
        return json_response(ResponseCode.FORBIDDEN, "Admin access required")
    _maybe_sync_server_accounts(db, workspace)
    return success_response(build_admin_monitoring(db, workspace))


# ---------------------------------------------------------------------------
# Connector ingest (node token authenticated)
# ---------------------------------------------------------------------------

@router.post("/ingest")
def usage_ingest(
    payload: dict = Body(...),
    db: Session = Depends(get_db),
    x_workspace_token: Optional[str] = Header(None),
):
    """Device daemons push normalized snapshots/events here with their node token."""
    workspace, node = resolve_machine_token(db, x_workspace_token or "")
    if workspace is None:
        return json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace token")
    if workspace.status == "deleted":
        return json_response(ResponseCode.NOT_FOUND, "Workspace not found")
    if not isinstance(payload, dict):
        return json_response(ResponseCode.BAD_REQUEST, "Invalid payload")
    if len(payload.get("accounts") or []) > 50 or len(payload.get("events") or []) > 500:
        return json_response(ResponseCode.BAD_REQUEST, "Usage payload too large")
    try:
        result = ingest_connector_payload(db, workspace, node, payload)
        touched = result.pop("touchedAccounts", [])
        alerts = evaluate_alerts(db, workspace, touched)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("usage ingest failed")
        return json_response(ResponseCode.INTERNAL_ERROR, "Usage ingest failed")
    return success_response({
        **result,
        "alertsEvaluated": len(alerts),
        "receivedAt": iso(datetime.now(timezone.utc)),
    })
