# -*- coding: utf-8 -*-
"""Account store, visibility rules and ingestion for usage monitoring.

Two planes, never blended:

* Provider snapshots — provider/CLI-reported quota windows, credits, plan and
  health. Absent values stay absent; nothing is defaulted to zero.
* Activity events — additive local/provider-stream records (tokens, estimated
  or provider-reported cost, model, context). Deduped on
  (device_id, provider, source, external_event_id).

No credential ever reaches this module: connector fingerprints are already
one-way hashes computed on the device, and server adapters read the stored
ModelAccess key only inside their own ``fetch_snapshot`` call.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.models import (
    ModelAccess,
    Node,
    Workspace,
    WorkspaceMembership,
    User,
)
from app.muzmesh.usage.models import (
    UsageAccount,
    UsageActivityEvent,
    UsageProviderSnapshot,
    UsageSnapshotPoint,
    UsageSyncState,
)
from app.muzmesh.usage.contracts import (
    AUTH_KINDS,
    ERROR_CODES,
    PROVIDERS,
    VISIBILITIES,
    clean_label,
    default_capabilities,
    iso,
    normalize_event,
    normalize_snapshot,
    parse_dt,
)

logger = logging.getLogger(__name__)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def norm_email(value: Optional[str]) -> Optional[str]:
    email = (value or "").strip().lower()
    return email or None


def _safe_dict(value: Any, limit: int = 2000) -> dict:
    return dict(value) if isinstance(value, dict) else {}


# ---------------------------------------------------------------------------
# Viewer context and privacy
# ---------------------------------------------------------------------------

def viewer_context(db: Session, workspace: Workspace, x_workspace_token: Optional[str], authorization: Optional[str]) -> dict:
    """Resolve who is asking, for visibility filtering.

    A signed-in person gets their email and workspace role; a machine
    credential has no email. Private personal accounts are only ever visible
    to the person who owns them — admins included.
    """
    from app.access import resolve_user_role, role_at_least
    from app.services.visibility import resolve_viewer

    viewer = resolve_viewer(db, workspace, x_workspace_token, authorization)
    email = norm_email(viewer.email) if viewer.kind == "human" else None
    role = None
    machine = viewer.kind == "machine"
    if email:
        role = resolve_user_role(db, workspace, authorization)
        if role is None and (workspace.creator_email or "").strip().lower() == email:
            role = "owner"
    is_admin = machine or role_at_least(role, "admin")
    return {
        "email": email,
        "role": role,
        "is_admin": bool(is_admin),
        "machine": bool(machine),
        "kind": viewer.kind,
    }


def can_view_account(account: UsageAccount, ctx: dict) -> bool:
    owner = norm_email(account.owner_email)
    email = ctx.get("email")
    visibility = account.visibility or "private"
    if email and owner and owner == email:
        return True
    if visibility == "workspace":
        return True
    if visibility == "admins":
        return bool(ctx.get("is_admin"))
    if visibility == "private":
        # Unowned server-managed workspace keys stay visible to admins/machines.
        return bool(ctx.get("is_admin") and not owner)
    return False


def can_manage_account(account: UsageAccount, ctx: dict) -> bool:
    owner = norm_email(account.owner_email)
    email = ctx.get("email")
    if email and owner and owner == email:
        return True
    visibility = account.visibility or "private"
    if visibility == "private":
        return bool(ctx.get("is_admin") and not owner)
    return bool(ctx.get("is_admin"))


def owner_display_allowed(account: UsageAccount, ctx: dict) -> bool:
    if (account.visibility or "private") != "private":
        return True
    return bool(ctx.get("email") and norm_email(account.owner_email) == ctx.get("email")) or bool(
        ctx.get("is_admin") and not norm_email(account.owner_email)
    )


def visible_accounts(db: Session, workspace_id: str, ctx: dict, *, provider: Optional[str] = None,
                     include_private_own: bool = True) -> list[UsageAccount]:
    stmt = select(UsageAccount).where(UsageAccount.workspace_id == str(workspace_id))
    if provider:
        stmt = stmt.where(UsageAccount.provider == provider)
    rows = db.execute(stmt.order_by(UsageAccount.created_at.asc())).scalars().all()
    return [a for a in rows if can_view_account(a, ctx)]


# ---------------------------------------------------------------------------
# Accounts, snapshots, sync state
# ---------------------------------------------------------------------------

def get_or_create_account(
    db: Session,
    workspace_id: str,
    *,
    provider: str,
    account_fingerprint: str,
    auth_kind: str = "unknown",
    label: Optional[str] = None,
    owner_email: Optional[str] = None,
    source: str = "connector",
    scope: str = "personal",
    visibility: str = "private",
    model_access_id: Optional[str] = None,
    meta: Optional[dict] = None,
) -> UsageAccount:
    fingerprint = (account_fingerprint or "").strip()[:64]
    workspace_id = str(workspace_id)
    row = db.execute(
        select(UsageAccount).where(
            UsageAccount.workspace_id == workspace_id,
            UsageAccount.provider == provider,
            UsageAccount.account_fingerprint == fingerprint,
        )
    ).scalar_one_or_none()
    if provider not in PROVIDERS:
        provider = "custom"
    if auth_kind not in AUTH_KINDS:
        auth_kind = "unknown"
    if visibility not in VISIBILITIES:
        visibility = "private"
    if row is None:
        row = UsageAccount(
            workspace_id=workspace_id,
            provider=provider,
            account_fingerprint=fingerprint,
            auth_kind=auth_kind,
            label=clean_label(label, 80),
            owner_email=norm_email(owner_email),
            model_access_id=str(model_access_id) if model_access_id else None,
            source=source,
            scope=scope,
            visibility=visibility,
            meta=_safe_dict(meta),
        )
        db.add(row)
        db.flush()
    else:
        if auth_kind != "unknown" and row.auth_kind != auth_kind:
            row.auth_kind = auth_kind
        if label and not row.label:
            row.label = clean_label(label, 80)
        if owner_email and not row.owner_email:
            row.owner_email = norm_email(owner_email)
        if model_access_id and not row.model_access_id:
            row.model_access_id = str(model_access_id)
        if source and row.source != source and source == "server":
            row.source = "server"
        if meta:
            merged = _safe_dict(row.meta)
            merged.update({k: v for k, v in meta.items() if v is not None})
            row.meta = merged
        row.updated_at = now_utc()
    return row


def _snapshot_meaningfully_differs(old_payload: dict, new_payload: dict) -> bool:
    if not old_payload:
        return True
    old_clean = {k: v for k, v in (old_payload or {}).items() if k not in ("observedAt",)}
    new_clean = {k: v for k, v in (new_payload or {}).items() if k not in ("observedAt",)}
    return old_clean != new_clean


def _win_seen(win: dict, fallback: Optional[datetime]) -> Optional[datetime]:
    return parse_dt(win.get("observedAt")) or fallback


def merge_windows(old: list, new: list, old_seen: Optional[datetime], new_seen: Optional[datetime], now: datetime) -> list:
    """One window per key from every device that reports this account: the most recently observed wins,
    so a computer with older or no data never hides a fresher number. Windows past their reset are dropped."""
    best: dict[str, dict] = {}
    for win, fallback in [(w, old_seen) for w in (old or [])] + [(w, new_seen) for w in (new or [])]:
        if not isinstance(win, dict) or not win.get("key"):
            continue
        reset = win.get("resetsAt")
        if isinstance(reset, (int, float)) and not isinstance(reset, bool) and reset < 10_000_000_000 and reset <= now.timestamp():
            continue
        cur = best.get(win["key"])
        seen, cur_seen = _win_seen(win, fallback), (_win_seen(cur, None) if cur else None)
        if cur is None or (seen and (cur_seen is None or aware(seen) >= aware(cur_seen))):
            best[win["key"]] = win
    return list(best.values())


def record_snapshot(
    db: Session,
    account: UsageAccount,
    snapshot: dict,
    *,
    source: str = "connector",
    stale_after_seconds: int = 900,
    append_history: bool = True,
) -> UsageProviderSnapshot:
    """Upsert the latest provider snapshot and append a history point when changed."""
    observed = parse_dt(snapshot.get("observedAt")) or now_utc()
    payload = dict(snapshot)
    payload["observedAt"] = iso(observed)
    health = payload.get("health") if isinstance(payload.get("health"), dict) else {}
    health_status = health.get("status") or "connected"
    error_code = health.get("errorCode")
    if error_code not in ERROR_CODES:
        error_code = None

    snap = db.execute(
        select(UsageProviderSnapshot).where(UsageProviderSnapshot.account_id == account.id)
    ).scalar_one_or_none()
    previous_payload = (snap.payload or {}) if snap else {}
    now = now_utc()
    if snap is not None:
        old_seen = aware(snap.observed_at)
        payload["windows"] = merge_windows(previous_payload.get("windows") or [], payload.get("windows") or [], old_seen, aware(observed), now)
        if old_seen and aware(observed) < old_seen:
            # An older report from another computer: keep the newer snapshot, only merge the windows above.
            snap.payload = {**previous_payload, "windows": payload["windows"]}
            account.updated_at = now
            return snap
    if snap is None:
        snap = UsageProviderSnapshot(
            account_id=account.id,
            payload=payload,
            observed_at=observed,
            received_at=now,
            source=source,
            health_status=health_status,
            error_code=error_code,
            stale_after_seconds=int(stale_after_seconds or 900),
        )
        db.add(snap)
    else:
        snap.payload = payload
        snap.observed_at = observed
        snap.received_at = now
        snap.source = source
        snap.health_status = health_status
        snap.error_code = error_code
        snap.stale_after_seconds = int(stale_after_seconds or 900)

    if append_history:
        last_point = db.execute(
            select(UsageSnapshotPoint)
            .where(UsageSnapshotPoint.account_id == account.id)
            .order_by(UsageSnapshotPoint.received_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        last_at = aware(last_point.received_at) if last_point else None
        changed = _snapshot_meaningfully_differs(previous_payload, payload)
        old_enough = last_at is None or (now - last_at) >= timedelta(minutes=10)
        if last_point is None or changed or old_enough:
            db.add(
                UsageSnapshotPoint(
                    account_id=account.id,
                    payload=payload,
                    observed_at=observed,
                    received_at=now,
                )
            )
    account.updated_at = now
    return snap


def update_sync_state(
    db: Session,
    workspace_id: str,
    account: UsageAccount,
    *,
    device_id: str,
    collector: str,
    data: Optional[dict] = None,
) -> UsageSyncState:
    data = data if isinstance(data, dict) else {}
    collector = clean_label(collector, 40) or clean_label(account.provider, 40) or "unknown"
    device_id = clean_label(device_id, 80) or "unknown"
    row = db.execute(
        select(UsageSyncState).where(
            UsageSyncState.account_id == account.id,
            UsageSyncState.device_id == device_id,
            UsageSyncState.collector == collector,
        )
    ).scalar_one_or_none()
    now = now_utc()
    last_attempt = parse_dt(data.get("lastAttemptAt")) or now
    last_success = parse_dt(data.get("lastSuccessAt"))
    error_code = clean_label(data.get("errorCode"), 40)
    if error_code not in ERROR_CODES:
        error_code = None
    backoff = parse_dt(data.get("backoffUntil"))
    next_poll = parse_dt(data.get("nextPollAt"))
    cursor = _safe_dict(data.get("cursor"))
    if row is None:
        row = UsageSyncState(
            workspace_id=str(workspace_id),
            account_id=account.id,
            device_id=device_id,
            collector=collector,
            last_attempt_at=last_attempt,
            last_success_at=last_success or (last_attempt if error_code is None else None),
            last_error_code=error_code,
            backoff_until=backoff,
            next_poll_at=next_poll,
            cursor=cursor,
            updated_at=now,
        )
        db.add(row)
    else:
        row.last_attempt_at = last_attempt
        if last_success is not None:
            row.last_success_at = last_success
        elif error_code is None:
            row.last_success_at = last_attempt
        row.last_error_code = error_code
        row.backoff_until = backoff
        row.next_poll_at = next_poll
        if cursor:
            row.cursor = cursor
        row.updated_at = now
    return row


# ---------------------------------------------------------------------------
# Connector ingestion
# ---------------------------------------------------------------------------

def _resolve_connector_accounts(db: Session, workspace: Workspace, node: Optional[Node], payload: dict,
                                device_id: str) -> list[UsageAccount]:
    touched: list[UsageAccount] = []
    owner_email = norm_email(node.owner_email) if node else None
    existing_by_key: dict[tuple[str, str], UsageAccount] = {}
    if owner_email:
        pass
    raw_accounts = payload.get("accounts")
    if not isinstance(raw_accounts, list):
        raw_accounts = []
    for raw in raw_accounts[:50]:
        if not isinstance(raw, dict):
            continue
        provider = clean_label(raw.get("provider"), 40) or "custom"
        if provider not in PROVIDERS:
            provider = "custom"
        fingerprint = clean_label(raw.get("accountFingerprint"), 64)
        if not fingerprint:
            continue
        auth_kind = clean_label(raw.get("authKind"), 30) or "unknown"
        if auth_kind not in AUTH_KINDS:
            auth_kind = "unknown"
        meta = _safe_dict(raw.get("meta"))
        # Only allow small, non-sensitive metadata keys through.
        meta = {k: clean_label(v, 160) for k, v in meta.items() if k in ("planType", "sourceVersion", "subscriptionPlan", "endpointHost", "accountEmail") and v is not None}
        label_hint = clean_label(raw.get("label"), 80)
        account = get_or_create_account(
            db,
            str(workspace.id),
            provider=provider,
            account_fingerprint=fingerprint,
            auth_kind=auth_kind,
            label=label_hint,
            owner_email=owner_email,
            source="connector",
            scope="personal",
            visibility="private",
            meta=meta,
        )
        # A connector only ever owns accounts of its own device owner. If a
        # fingerprint collides with someone else's account, do not overwrite it.
        if owner_email and account.owner_email and account.owner_email != owner_email:
            continue
        if owner_email and not account.owner_email:
            account.owner_email = owner_email
        snapshot_raw = raw.get("snapshot") if isinstance(raw.get("snapshot"), dict) else raw
        snapshot = normalize_snapshot(snapshot_raw, provider=provider, auth_kind=auth_kind, source="connector")
        if not account.label:
            hint = snapshot.get("accountLabelHint") or snapshot.get("planType")
            if hint:
                account.label = clean_label(hint, 80)
        email_hint = meta.get("accountEmail")
        if email_hint and (account.meta or {}).get("accountEmail") != email_hint:
            merged = _safe_dict(account.meta)
            merged["accountEmail"] = str(email_hint).strip().lower()
            account.meta = merged
        if snapshot.get("planType") and not (account.meta or {}).get("planType"):
            merged = _safe_dict(account.meta)
            merged["planType"] = snapshot["planType"]
            account.meta = merged
        stale_after = raw.get("staleAfterSeconds")
        try:
            stale_after = int(stale_after) if stale_after is not None else 900
        except (TypeError, ValueError):
            stale_after = 900
        stale_after = max(60, min(stale_after, 86400))
        record_snapshot(db, account, snapshot, source="connector", stale_after_seconds=stale_after)
        sync = raw.get("sync")
        if isinstance(sync, dict):
            update_sync_state(
                db, str(workspace.id), account,
                device_id=device_id,
                collector=sync.get("collector") or raw.get("collector") or provider,
                data=sync,
            )
        touched.append(account)
        existing_by_key[(provider, fingerprint)] = account
    # Accounts that only report sync state (e.g. auth expired, no snapshot).
    for raw in (payload.get("sync") if isinstance(payload.get("sync"), list) else [])[:50]:
        if not isinstance(raw, dict):
            continue
        provider = clean_label(raw.get("provider"), 40) or "custom"
        if provider not in PROVIDERS:
            provider = "custom"
        fingerprint = clean_label(raw.get("accountFingerprint"), 64)
        if not fingerprint:
            continue
        account = existing_by_key.get((provider, fingerprint))
        if account is None:
            account = get_or_create_account(
                db, str(workspace.id),
                provider=provider, account_fingerprint=fingerprint,
                auth_kind=clean_label(raw.get("authKind"), 30) or "unknown",
                label=clean_label(raw.get("label"), 80),
                owner_email=owner_email, source="connector",
                scope="personal", visibility="private",
            )
            if owner_email and account.owner_email and account.owner_email != owner_email:
                continue
        update_sync_state(
            db, str(workspace.id), account,
            device_id=device_id,
            collector=raw.get("collector") or provider,
            data=raw,
        )
    return touched


def _account_map_for_workspace(db: Session, workspace_id: str) -> dict[tuple[str, str], UsageAccount]:
    rows = db.execute(
        select(UsageAccount).where(UsageAccount.workspace_id == str(workspace_id))
    ).scalars().all()
    return {(r.provider, r.account_fingerprint): r for r in rows}


def ingest_connector_payload(
    db: Session,
    workspace: Workspace,
    node: Optional[Node],
    payload: dict,
    *,
    device_id: Optional[str] = None,
) -> dict:
    """Ingest snapshots, sync state and activity events from a connector.

    Idempotent for events per (device_id, provider, source, external_event_id).
    Caller commits; this flushes and returns counts and the touched accounts.
    """
    payload = payload if isinstance(payload, dict) else {}
    resolved_device = clean_label(device_id or payload.get("deviceId") or (str(node.id) if node else ""), 80) or "unknown"
    touched_accounts = _resolve_connector_accounts(db, workspace, node, payload, resolved_device)
    account_map = _account_map_for_workspace(db, str(workspace.id))
    owner_email = norm_email(node.owner_email) if node else None

    raw_events = payload.get("events")
    events_in = raw_events if isinstance(raw_events, list) else []
    normalized: list[dict] = []
    for raw in events_in[:500]:
        event = normalize_event(raw, device_id=resolved_device)
        if event is not None:
            normalized.append(event)

    incoming_keys = {(e["device_id"], e["provider"], e["source"], e["external_event_id"]) for e in normalized}
    existing_keys: set[tuple[str, str, str, str]] = set()
    if incoming_keys:
        ext_ids = list({e["external_event_id"] for e in normalized})[:600]
        rows = db.execute(
            select(
                UsageActivityEvent.device_id,
                UsageActivityEvent.provider,
                UsageActivityEvent.source,
                UsageActivityEvent.external_event_id,
            ).where(UsageActivityEvent.external_event_id.in_(ext_ids))
        ).all()
        existing_keys = {tuple(r) for r in rows}

    created = 0
    duplicates = 0
    skipped = max(0, len(events_in) - len(normalized))
    linked_accounts: set[str] = set()
    for e in normalized:
        key = (e["device_id"], e["provider"], e["source"], e["external_event_id"])
        if key in existing_keys:
            duplicates += 1
            continue
        existing_keys.add(key)
        account = account_map.get((e["provider"], e["account_fingerprint"] or "")) if e.get("account_fingerprint") else None
        if account is not None and owner_email:
            # Never attach this device's activity to another person's account.
            if norm_email(account.owner_email) not in (None, owner_email):
                account = None
        row = UsageActivityEvent(
            workspace_id=str(workspace.id),
            account_id=account.id if account else None,
            device_id=e["device_id"],
            provider=e["provider"],
            agent_name=e["agent_name"],
            project_key=e["project_key"],
            project_label=e["project_label"],
            session_id=e["session_id"],
            external_event_id=e["external_event_id"],
            model_id=e["model_id"],
            model_reported=bool(e["model_reported"]),
            reasoning_effort_configured=e["reasoning_effort_configured"],
            reasoning_effort_effective=e["reasoning_effort_effective"],
            effort_source=e["effort_source"],
            input_tokens=e["input_tokens"],
            output_tokens=e["output_tokens"],
            cached_read_tokens=e["cached_read_tokens"],
            cache_write_tokens=e["cache_write_tokens"],
            reasoning_tokens=e["reasoning_tokens"],
            context_window_size=e["context_window_size"],
            context_used_tokens=e["context_used_tokens"],
            context_used_percent=e["context_used_percent"],
            duration_ms=e["duration_ms"],
            cost_amount_usd=e["cost_amount_usd"],
            cost_kind=e["cost_kind"],
            cost_source=e["cost_source"],
            source=e["source"],
            occurred_at=e["occurred_at"],
        )
        db.add(row)
        created += 1
        if account:
            linked_accounts.add(account.id)

    # Link untouched snapshot accounts that have no events yet? They are
    # already in touched_accounts and get alert evaluation.
    db.flush()
    return {
        "deviceId": resolved_device,
        "accounts": len(touched_accounts),
        "snapshots": len(touched_accounts),
        "eventsReceived": len(events_in),
        "eventsCreated": created,
        "eventsDuplicate": duplicates,
        "eventsSkipped": skipped,
        "accountIds": [a.id for a in touched_accounts],
        "linkedAccountIds": sorted(linked_accounts),
        "touchedAccounts": touched_accounts,
    }


# ---------------------------------------------------------------------------
# Server-side stored ModelAccess keys
# ---------------------------------------------------------------------------

def canonical_provider_for_model_access(provider: Optional[str]) -> str:
    p = (provider or "").strip().lower()
    if "openrouter" in p:
        return "openrouter"
    if "deepseek" in p:
        return "deepseek"
    if p in ("claude", "claude_code", "anthropic"):
        return "claude_code"
    if p in ("codex", "openai"):
        return "codex"
    if p in ("opencode",):
        return "opencode"
    return "custom"


def sync_model_access_accounts(db: Session, workspace: Workspace) -> list[UsageAccount]:
    """Mirror active ModelAccess rows into shared usage accounts (no keys stored)."""
    from app.muzmesh.usage.providers import adapter_for

    rows = db.execute(
        select(ModelAccess).where(
            ModelAccess.workspace_id == str(workspace.id),
            func.coalesce(ModelAccess.status, "active") == "active",
        )
    ).scalars().all()
    accounts: list[UsageAccount] = []
    for entry in rows:
        provider = canonical_provider_for_model_access(entry.provider)
        adapter = adapter_for(provider)
        credential = {
            "api_key": entry.api_key,
            "base_url": entry.base_url,
            "label": entry.label,
            "provider": provider,
        }
        described = adapter.describe(credential)
        meta = {"modelAccessProvider": entry.provider}
        account = get_or_create_account(
            db,
            str(workspace.id),
            provider=provider,
            account_fingerprint=described["account_fingerprint"],
            auth_kind="api_key",
            label=described.get("label") or entry.label,
            owner_email=norm_email(entry.created_by) or norm_email(workspace.creator_email),
            source="server",
            scope="workspace",
            visibility="workspace",
            model_access_id=str(entry.id),
            meta=meta,
        )
        if account.label != (entry.label or account.label):
            account.label = clean_label(entry.label, 80) or account.label
        if account.model_access_id != str(entry.id):
            account.model_access_id = str(entry.id)
        if account.owner_email is None:
            account.owner_email = norm_email(entry.created_by) or norm_email(workspace.creator_email)
        accounts.append(account)
    db.flush()
    return accounts


async def refresh_server_accounts(
    db: Session,
    workspace: Workspace,
    *,
    provider: Optional[str] = None,
    account_ids: Optional[list[str]] = None,
) -> list[UsageAccount]:
    """Query provider APIs for stored workspace keys and record snapshots."""
    from app.muzmesh.usage.providers import adapter_for

    sync_model_access_accounts(db, workspace)
    rows = db.execute(
        select(UsageAccount).where(
            UsageAccount.workspace_id == str(workspace.id),
            UsageAccount.source == "server",
        )
    ).scalars().all()
    refreshed: list[UsageAccount] = []
    for account in rows:
        if provider and account.provider != provider:
            continue
        if account_ids and account.id not in account_ids:
            continue
        if account.provider in ("claude_code", "codex", "opencode"):
            # No org/admin cost API without an admin key; mark honestly.
            snapshot = normalize_snapshot(
                {
                    "observedAt": now_utc().isoformat(),
                    "health": {"status": "unavailable", "errorCode": "requires_admin_key"},
                    "capabilities": default_capabilities(account.provider, "api_key"),
                    "unsupported": [
                        {"metric": "actual_cost", "reason": "requires_admin_key"},
                        {"metric": "subscription_windows", "reason": "not_supported_by_auth_mode"},
                    ],
                },
                provider=account.provider,
                auth_kind="api_key",
                source="server",
            )
            record_snapshot(db, account, snapshot, source="server", stale_after_seconds=3600)
            update_sync_state(
                db, str(workspace.id), account,
                device_id="server", collector="server",
                data={"lastAttemptAt": now_utc(), "lastSuccessAt": now_utc(), "errorCode": None},
            )
            refreshed.append(account)
            continue
        entry = db.get(ModelAccess, account.model_access_id) if account.model_access_id else None
        if entry is None:
            continue
        adapter = adapter_for(account.provider)
        credential = {
            "api_key": entry.api_key,
            "base_url": entry.base_url,
            "label": entry.label,
            "provider": account.provider,
        }
        try:
            snapshot = await adapter.fetch_snapshot(credential)
        except Exception:  # never let one provider failure break the refresh
            logger.exception("usage provider refresh failed for account %s", account.id)
            snapshot = adapter.error_snapshot("unreachable", status="unreachable")
        record_snapshot(db, account, snapshot, source="server", stale_after_seconds=900)
        health = snapshot.get("health") or {}
        update_sync_state(
            db, str(workspace.id), account,
            device_id="server", collector="server",
            data={
                "lastAttemptAt": now_utc(),
                "lastSuccessAt": now_utc() if health.get("errorCode") is None else None,
                "errorCode": health.get("errorCode"),
                "cursor": {},
            },
        )
        refreshed.append(account)
    db.flush()
    return refreshed


# ---------------------------------------------------------------------------
# Serialization
# ---------------------------------------------------------------------------

def serialize_sync_state(row: UsageSyncState) -> dict:
    return {
        "id": row.id,
        "accountId": row.account_id,
        "deviceId": row.device_id,
        "collector": row.collector,
        "lastAttemptAt": iso(aware(row.last_attempt_at)),
        "lastSuccessAt": iso(aware(row.last_success_at)),
        "lastErrorCode": row.last_error_code,
        "backoffUntil": iso(aware(row.backoff_until)),
        "nextPollAt": iso(aware(row.next_poll_at)),
        "updatedAt": iso(aware(row.updated_at)),
    }


def serialize_event(row: UsageActivityEvent, *, include_ids: bool = False) -> dict:
    out = {
        "id": row.id if include_ids else None,
        "provider": row.provider,
        "accountId": row.account_id,
        "deviceId": row.device_id,
        "agentName": row.agent_name,
        "projectKey": row.project_key,
        "projectLabel": row.project_label,
        "sessionId": row.session_id,
        "modelId": row.model_id,
        "modelReported": bool(row.model_reported),
        "reasoningEffortConfigured": row.reasoning_effort_configured,
        "reasoningEffortEffective": row.reasoning_effort_effective,
        "effortSource": row.effort_source,
        "tokens": {
            "input": row.input_tokens,
            "output": row.output_tokens,
            "cachedRead": row.cached_read_tokens,
            "cacheWrite": row.cache_write_tokens,
            "reasoning": row.reasoning_tokens,
        },
        "context": {
            "windowSize": row.context_window_size,
            "usedTokens": row.context_used_tokens,
            "usedPercent": float(row.context_used_percent) if row.context_used_percent is not None else None,
        },
        "durationMs": row.duration_ms,
        "cost": {
            "amountUsd": float(row.cost_amount_usd) if row.cost_amount_usd is not None else None,
            "kind": row.cost_kind,
            "source": row.cost_source,
        },
        "source": row.source,
        "occurredAt": iso(aware(row.occurred_at)),
        "receivedAt": iso(aware(row.received_at)),
    }
    return out


def latest_activity_for_account(snapshot: Optional[UsageProviderSnapshot], latest_event: Optional[UsageActivityEvent]) -> Optional[dict]:
    """Prefer the live provider/stream view, fall back to the newest event.

    Never invents a model or context value: absent fields stay null.
    """
    live = None
    if snapshot and isinstance(snapshot.payload, dict):
        live = snapshot.payload.get("liveSession")
    out: dict[str, Any] = {
        "modelId": None,
        "modelVersion": None,
        "modelReported": None,
        "reasoningEffortConfigured": None,
        "reasoningEffortEffective": None,
        "effortSource": None,
        "contextWindowSize": None,
        "contextUsedTokens": None,
        "contextUsedPercent": None,
        "sessionId": None,
        "agentName": None,
        "durationMs": None,
        "costAmountUsd": None,
        "costKind": None,
        "observedAt": None,
        "origin": None,
    }
    if isinstance(live, dict) and any(
        live.get(k) is not None
        for k in ("modelId", "contextUsedPercent", "contextUsedTokens", "reasoningEffortEffective", "sessionId")
    ):
        out.update({
            "modelId": live.get("modelId"),
            "modelVersion": live.get("modelVersion"),
            "modelReported": live.get("modelReported"),
            "reasoningEffortConfigured": live.get("reasoningEffortConfigured"),
            "reasoningEffortEffective": live.get("reasoningEffortEffective"),
            "effortSource": live.get("effortSource"),
            "contextWindowSize": live.get("contextWindowSize"),
            "contextUsedTokens": live.get("contextUsedTokens"),
            "contextUsedPercent": live.get("contextUsedPercent"),
            "sessionId": live.get("sessionId"),
            "agentName": live.get("agentName"),
            "durationMs": live.get("durationMs"),
            "costAmountUsd": live.get("costEstimatedUsd"),
            "costKind": live.get("costKind"),
            "observedAt": live.get("observedAt"),
            "origin": "provider_stream",
        })
        return out
    if latest_event is not None:
        out.update({
            "modelId": latest_event.model_id,
            "modelReported": bool(latest_event.model_reported),
            "reasoningEffortConfigured": latest_event.reasoning_effort_configured,
            "reasoningEffortEffective": latest_event.reasoning_effort_effective,
            "effortSource": latest_event.effort_source,
            "contextWindowSize": latest_event.context_window_size,
            "contextUsedTokens": latest_event.context_used_tokens,
            "contextUsedPercent": float(latest_event.context_used_percent) if latest_event.context_used_percent is not None else None,
            "sessionId": latest_event.session_id,
            "agentName": latest_event.agent_name,
            "durationMs": latest_event.duration_ms,
            "costAmountUsd": float(latest_event.cost_amount_usd) if latest_event.cost_amount_usd is not None else None,
            "costKind": latest_event.cost_kind,
            "observedAt": iso(aware(latest_event.occurred_at)),
            "origin": latest_event.source,
        })
        return out
    return None


def serialize_account(
    account: UsageAccount,
    *,
    snapshot: Optional[UsageProviderSnapshot],
    syncs: list[UsageSyncState],
    latest_event: Optional[UsageActivityEvent],
    ctx: dict,
    now: Optional[datetime] = None,
) -> dict:
    now = now or now_utc()
    payload = dict(snapshot.payload) if snapshot and isinstance(snapshot.payload, dict) else None
    caps = (payload or {}).get("capabilities") or default_capabilities(account.provider, account.auth_kind)
    health_reported = ((payload or {}).get("health") or {}) if payload else {}
    observed_at = aware(snapshot.observed_at) if snapshot else None
    received_at = aware(snapshot.received_at) if snapshot else None
    stale_after = int(snapshot.stale_after_seconds or 900) if snapshot else 900
    stale = False
    if snapshot is not None:
        reference = observed_at or received_at
        if reference is not None and (now - reference).total_seconds() > stale_after:
            stale = True
    last_sync_success = None
    for s in syncs:
        t = aware(s.last_success_at)
        if t and (last_sync_success is None or t > last_sync_success):
            last_sync_success = t
    reported_status = (snapshot.health_status if snapshot else None) or health_reported.get("status") or (
        "connected" if snapshot else "unavailable"
    )
    error_code = (snapshot.error_code if snapshot else None) or health_reported.get("errorCode")
    effective_status = reported_status
    if stale and reported_status == "connected":
        effective_status = "stale"
    if snapshot is None and not syncs:
        effective_status = "unavailable"
    # No snapshot but latest sync failed -> surface its failure, not a fake zero.
    if snapshot is None and latest_event is None and syncs:
        from app.muzmesh.usage.contracts import ERROR_CODES as _EC
        latest_sync = max(syncs, key=lambda s: aware(s.last_attempt_at) or datetime.min.replace(tzinfo=timezone.utc))
        if latest_sync.last_error_code:
            err = latest_sync.last_error_code
            if err in ("auth_expired", "forbidden"):
                effective_status = "auth_expired"
            elif err == "rate_limited":
                effective_status = "rate_limited"
            elif err == "unreachable":
                effective_status = "unreachable"
            else:
                effective_status = "unavailable"
            error_code = err

    windows = []
    for win in (payload or {}).get("windows") or []:
        if not isinstance(win, dict):
            continue
        resets_at = win.get("resetsAt")
        reset_iso = iso(parse_dt(resets_at)) if resets_at else None
        reset_in = None
        if resets_at:
            try:
                reset_dt = parse_dt(resets_at)
                if reset_dt:
                    reset_in = max(0, int((reset_dt - now).total_seconds()))
            except Exception:
                reset_in = None
        used_percent = win.get("usedPercent")
        remaining_percent = None
        if used_percent is not None:
            try:
                remaining_percent = max(0.0, round(100.0 - float(used_percent), 2))
            except (TypeError, ValueError):
                remaining_percent = None
        windows.append({
            "key": win.get("key"),
            "label": win.get("label"),
            "usedPercent": used_percent,
            "remainingPercent": remaining_percent,
            "resetsAt": reset_iso,
            "resetsAtMs": int(resets_at) * 1000 if isinstance(resets_at, (int, float)) and not isinstance(resets_at, bool) and resets_at < 10_000_000_000 else reset_iso and int(parse_dt(resets_at).timestamp() * 1000),
            "resetsInSeconds": reset_in,
            "windowMinutes": win.get("windowMinutes"),
            "observedAt": win.get("observedAt"),
            "usedUsd": win.get("usedUsd"),
            "limitUsd": win.get("limitUsd"),
            "limitRemainingUsd": win.get("limitRemainingUsd"),
            "period": win.get("period"),
            "source": "provider",
        })

    owner = norm_email(account.owner_email)
    display_label = account.label or ((payload or {}).get("accountLabelHint")) or account.provider
    meta = _safe_dict(account.meta)
    return {
        "id": account.id,
        "provider": account.provider,
        "authKind": account.auth_kind,
        "label": display_label,
        "ownerEmail": account.owner_email if owner_display_allowed(account, ctx) else None,
        "accountEmail": meta.get("accountEmail") if owner_display_allowed(account, ctx) else None,
        "isOwn": bool(ctx.get("email") and owner and owner == ctx.get("email")),
        "source": account.source,
        "scope": account.scope,
        "visibility": account.visibility,
        "isShared": (account.visibility or "private") != "private",
        "canManage": can_manage_account(account, ctx),
        "planType": (payload or {}).get("planType") or meta.get("planType"),
        "createdAt": iso(aware(account.created_at)),
        "updatedAt": iso(aware(account.updated_at)),
        "observedAt": iso(observed_at),
        "receivedAt": iso(received_at),
        "snapshotSource": snapshot.source if snapshot else None,
        "capabilities": caps,
        "windows": windows,
        "credits": (payload or {}).get("credits"),
        "health": {
            "status": effective_status,
            "reportedStatus": reported_status,
            "errorCode": error_code,
            "stale": stale,
            "staleAfterSeconds": stale_after,
            "retryAfterSeconds": health_reported.get("retryAfterSeconds"),
            "lastSuccessAt": iso(last_sync_success) or iso(observed_at),
        },
        "sync": [serialize_sync_state(s) for s in syncs],
        "latestActivity": latest_activity_for_account(snapshot, latest_event),
        "unsupported": (payload or {}).get("unsupported") or [],
        "rateLimitReached": (payload or {}).get("rateLimitReached"),
        "unavailable": [m for m, c in (caps or {}).items() if isinstance(c, dict) and c.get("status") == "unavailable"],
    }


def serialize_accounts_for_workspace(
    db: Session,
    workspace: Workspace,
    ctx: dict,
    *,
    provider: Optional[str] = None,
    account_ids: Optional[list[str]] = None,
) -> list[dict]:
    accounts = visible_accounts(db, str(workspace.id), ctx, provider=provider)
    if account_ids:
        ids = set(account_ids)
        accounts = [a for a in accounts if a.id in ids]
    if not accounts:
        return []
    ids = [a.id for a in accounts]
    snapshots = {
        s.account_id: s
        for s in db.execute(
            select(UsageProviderSnapshot).where(UsageProviderSnapshot.account_id.in_(ids))
        ).scalars().all()
    }
    sync_rows = db.execute(
        select(UsageSyncState).where(UsageSyncState.account_id.in_(ids)).order_by(UsageSyncState.updated_at.desc())
    ).scalars().all()
    sync_by_account: dict[str, list[UsageSyncState]] = {}
    for s in sync_rows:
        sync_by_account.setdefault(s.account_id, []).append(s)
    # Latest event per account (portable: fetch latest few per account via window-free query)
    latest_by_account: dict[str, UsageActivityEvent] = {}
    for account_id in ids:
        ev = db.execute(
            select(UsageActivityEvent)
            .where(UsageActivityEvent.account_id == account_id)
            .order_by(UsageActivityEvent.occurred_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if ev is not None:
            latest_by_account[account_id] = ev
    now = now_utc()
    return [
        serialize_account(
            a,
            snapshot=snapshots.get(a.id),
            syncs=sync_by_account.get(a.id, []),
            latest_event=latest_by_account.get(a.id),
            ctx=ctx,
            now=now,
        )
        for a in accounts
    ]


# ---------------------------------------------------------------------------
# Notification recipients / prefs helpers
# ---------------------------------------------------------------------------

def workspace_admin_emails(db: Session, workspace: Workspace) -> list[str]:
    emails: set[str] = set()
    creator = norm_email(workspace.creator_email)
    if creator:
        emails.add(creator)
    rows = db.execute(
        select(User.email)
        .join(WorkspaceMembership, WorkspaceMembership.user_id == User.id)
        .where(
            WorkspaceMembership.workspace_id == str(workspace.id),
            WorkspaceMembership.role.in_(("owner", "admin")),
        )
    ).all()
    for (email,) in rows:
        e = norm_email(email)
        if e:
            emails.add(e)
    return sorted(emails)


def alert_recipients(db: Session, workspace: Workspace, account: UsageAccount) -> list[str]:
    """Who should hear about an account alert.

    Personal/private accounts notify only their owner. Shared workspace
    accounts notify the owner plus workspace admins (who are allowed to see
    shared accounts).
    """
    emails: list[str] = []
    owner = norm_email(account.owner_email)
    visibility = account.visibility or "private"
    if owner:
        emails.append(owner)
    if visibility != "private" or account.scope == "workspace":
        for e in workspace_admin_emails(db, workspace):
            if e not in emails:
                emails.append(e)
    return emails
