# -*- coding: utf-8 -*-
"""Usage alert evaluation: thresholds, resets, rate limits, auth, health, spend.

Edge-triggered and idempotent per (account, alert_key). Evaluated on snapshot
ingest and server refresh; produces in-app notifications (and mobile pushes
through ``notify``) honouring each recipient's notification preferences.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Workspace,
)
from app.muzmesh.usage.models import (
    UsageAccount,
    UsageAlertState,
    UsageNotificationPrefs,
    UsageProviderSnapshot,
)
from app.services.notify import notify
from app.muzmesh.usage.contracts import ERROR_CODES, iso, parse_dt
from app.muzmesh.usage.service import alert_recipients, aware, now_utc

logger = logging.getLogger(__name__)

DEFAULT_THRESHOLDS = (75, 90, 100)

DEFAULT_PREFS: dict[str, Any] = {
    "enabled": True,
    "thresholds": list(DEFAULT_THRESHOLDS),
    "resets": True,
    "rateLimit": True,
    "authExpiry": True,
    "connectivity": True,
    "spendThresholdUsd": None,
    "lowBalanceUsd": None,
    "push": True,
}


def normalize_prefs(raw: Any, base: Optional[dict] = None) -> dict:
    merged = dict(DEFAULT_PREFS)
    if isinstance(base, dict):
        merged.update({k: v for k, v in base.items() if k in DEFAULT_PREFS})
    if not isinstance(raw, dict):
        return merged
    if "enabled" in raw:
        merged["enabled"] = bool(raw["enabled"])
    if "push" in raw:
        merged["push"] = bool(raw["push"])
    for key in ("resets", "rateLimit", "authExpiry", "connectivity"):
        if key in raw:
            merged[key] = bool(raw[key])
    if "thresholds" in raw:
        values = raw.get("thresholds")
        if isinstance(values, list):
            cleaned = sorted({int(v) for v in values if isinstance(v, (int, float)) and not isinstance(v, bool) and 1 <= int(v) <= 100})
            merged["thresholds"] = cleaned
        else:
            merged["thresholds"] = []
    for usd_key in ("spendThresholdUsd", "lowBalanceUsd"):
        if usd_key in raw:
            value = raw.get(usd_key)
            if value is None or value == "":
                merged[usd_key] = None
            elif isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0:
                merged[usd_key] = round(float(value), 2)
            else:
                merged[usd_key] = merged.get(usd_key)
    return merged


def get_prefs(db: Session, workspace_id: str, email: str) -> dict:
    row = db.get(UsageNotificationPrefs, (str(workspace_id), (email or "").strip().lower()))
    return normalize_prefs(row.prefs if row else None)


def prefs_for_recipients(db: Session, workspace_id: str, emails: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for email in emails:
        if email and email not in out:
            out[email] = get_prefs(db, workspace_id, email)
    return out


def save_prefs(db: Session, workspace_id: str, email: str, raw: Any) -> dict:
    email = (email or "").strip().lower()
    row = db.get(UsageNotificationPrefs, (str(workspace_id), email))
    current = row.prefs if row else None
    merged = normalize_prefs(raw, base=current)
    if row is None:
        row = UsageNotificationPrefs(workspace_id=str(workspace_id), user_email=email, prefs=merged, updated_at=now_utc())
        db.add(row)
    else:
        row.prefs = merged
        row.updated_at = now_utc()
    db.flush()
    return merged


def _window_cycle(win: dict, observed: datetime) -> str:
    resets = win.get("resetsAt")
    if resets:
        return f"r{int(resets)}"
    minutes = win.get("windowMinutes")
    if isinstance(minutes, int) and minutes > 0:
        bucket = int(observed.timestamp() // (minutes * 60))
        return f"b{bucket}"
    period = win.get("period")
    if isinstance(period, str) and period in ("daily", "weekly", "monthly"):
        span = {"daily": 86400, "weekly": 7 * 86400, "monthly": 30 * 86400}[period]
        return f"p{int(observed.timestamp() // span)}"
    # Daily fallback cycle so a missing reset never turns an alert into a
    # once-ever event.
    return f"d{observed.strftime('%Y-%m-%d')}"


def _get_state(db: Session, account_id: str, alert_key: str) -> Optional[UsageAlertState]:
    return db.execute(
        select(UsageAlertState).where(
            UsageAlertState.account_id == account_id,
            UsageAlertState.alert_key == alert_key,
        )
    ).scalar_one_or_none()


def _fire_state(
    db: Session,
    workspace_id: str,
    account: UsageAccount,
    *,
    alert_key: str,
    alert_type: str,
    window_key: Optional[str] = None,
    threshold: Optional[float] = None,
    reset_at: Optional[int] = None,
    details: Optional[dict] = None,
    cooldown: Optional[timedelta] = None,
) -> tuple[bool, Optional[UsageAlertState]]:
    """Create/update the edge state. Returns (should_notify, state)."""
    now = now_utc()
    row = _get_state(db, account.id, alert_key)
    if row is not None:
        fired = aware(row.fired_at)
        if fired is not None:
            if cooldown is None:
                return False, row
            if now - fired < cooldown:
                return False, row
        row.fired_at = now
        row.cooldown_until = now + cooldown if cooldown else None
        row.threshold = threshold
        row.reset_at = reset_at
        if details:
            row.details = details
        return True, row
    row = UsageAlertState(
        workspace_id=str(workspace_id),
        account_id=account.id,
        alert_key=alert_key,
        alert_type=alert_type,
        window_key=window_key,
        threshold=threshold,
        reset_at=reset_at,
        fired_at=now,
        cooldown_until=now + cooldown if cooldown else None,
        details=details or {},
    )
    db.add(row)
    db.flush()
    return True, row


def _fmt_usd(value: float) -> str:
    return f"${value:,.2f}"


def _emit(
    db: Session,
    workspace: Workspace,
    account: UsageAccount,
    recipients_prefs: dict[str, dict],
    *,
    alert_type: str,
    title: str,
    message: str,
    priority: str = "normal",
    reason: str = "usage_quota",
    pref_check=None,
) -> int:
    sent = 0
    label = account.label or account.provider
    for email, prefs in recipients_prefs.items():
        if not prefs.get("enabled", True):
            continue
        if pref_check is not None and not pref_check(prefs):
            continue
        notify(
            db,
            str(workspace.id),
            source="usage",
            title=title,
            message=message,
            priority=priority,
            link_url=f"/usage?account={account.id}",
            reason=reason,
            push=bool(prefs.get("push", True)),
            recipient_email=email,
            kind="usage",
            action_ref=account.id,
        )
        sent += 1
    return sent


def evaluate_alerts(db: Session, workspace: Workspace, accounts: list[UsageAccount]) -> list[dict]:
    """Evaluate alert rules for the given accounts. Caller commits."""
    fired: list[dict] = []
    for account in accounts:
        try:
            fired.extend(_evaluate_account(db, workspace, account))
        except Exception:  # alerts must never break ingestion
            logger.exception("usage alert evaluation failed for account %s", account.id)
    return fired


def _evaluate_account(db: Session, workspace: Workspace, account: UsageAccount) -> list[dict]:
    now = now_utc()
    snapshot = db.execute(
        select(UsageProviderSnapshot).where(UsageProviderSnapshot.account_id == account.id)
    ).scalar_one_or_none()
    if snapshot is None or not isinstance(snapshot.payload, dict):
        return []
    payload = snapshot.payload
    observed = aware(snapshot.observed_at) or now
    recipients = alert_recipients(db, workspace, account)
    if not recipients:
        return []
    recipients_prefs = prefs_for_recipients(db, str(workspace.id), recipients)
    label = account.label or account.provider
    results: list[dict] = []

    # --- quota windows: thresholds, resets, spend/balance rules -----------
    seen_windows: dict[str, dict] = {}
    for win in payload.get("windows") or []:
        if not isinstance(win, dict):
            continue
        wkey = win.get("key") or "custom"
        used = win.get("usedPercent")
        cycle = _window_cycle(win, observed)
        resets_at = win.get("resetsAt")
        reset_iso = iso(parse_dt(resets_at)) if resets_at else None
        window_name = win.get("label") or wkey.replace("_", " ")
        seen = _get_state(db, account.id, f"seen:{wkey}")
        previous = (seen.details if seen and isinstance(seen.details, dict) else {})
        if used is not None:
            try:
                used_f = float(used)
            except (TypeError, ValueError):
                used_f = None
        else:
            used_f = None
        # Reset detection: only after we have seen this window before and the
        # reset marker or utilization indicates a new cycle.
        if used_f is not None:
            prev_reset = previous.get("resetsAt")
            prev_used = previous.get("usedPercent")
            did_reset = False
            if previous:
                if resets_at and prev_reset and int(resets_at) > int(prev_reset):
                    did_reset = True
                elif prev_used is not None and used_f < float(prev_used) - 5 and cycle != previous.get("cycle"):
                    did_reset = True
                elif prev_reset and not resets_at and used_f < float(prev_used or 100) - 5:
                    did_reset = True
            if did_reset:
                key = f"reset:{wkey}:{cycle}"
                should, _ = _fire_state(
                    db, str(workspace.id), account,
                    alert_key=key, alert_type="reset", window_key=wkey,
                    reset_at=int(resets_at) if resets_at else None,
                    details={"usedPercent": used_f, "cycle": cycle},
                )
                if should:
                    title = f"{label}: {window_name} limit reset"
                    message = (
                        f"The {window_name} window reset"
                        + (f" and now shows {used_f:.0f}% used." if used_f is not None else ".")
                    )
                    sent = _emit(
                        db, workspace, account, recipients_prefs,
                        alert_type="reset", title=title, message=message,
                        priority="normal", reason="usage_reset",
                        pref_check=lambda p: bool(p.get("resets", True)),
                    )
                    results.append({"accountId": account.id, "type": "reset", "window": wkey, "sent": sent})
            # Threshold crossing, edge-triggered per cycle.
            if used_f is not None:
                for threshold in DEFAULT_THRESHOLDS:
                    if used_f < threshold:
                        break
                    key = f"threshold:{wkey}:{threshold}:{cycle}"
                    should, _ = _fire_state(
                        db, str(workspace.id), account,
                        alert_key=key, alert_type="threshold", window_key=wkey,
                        threshold=float(threshold),
                        reset_at=int(resets_at) if resets_at else None,
                        details={"usedPercent": used_f, "cycle": cycle, "label": window_name},
                    )
                    if not should:
                        continue
                    title = f"{label}: {window_name} at {used_f:.0f}% (crossed {threshold}%)"
                    message = (
                        f"{label} has used {used_f:.0f}% of its {window_name} window, crossing the {threshold}% alert threshold"
                        + (f" (resets {reset_iso})." if reset_iso else ".")
                    )
                    sent = _emit(
                        db, workspace, account, recipients_prefs,
                        alert_type="threshold", title=title, message=message,
                        priority="high" if threshold >= 90 else "normal",
                        reason="usage_quota",
                        pref_check=lambda p, t=threshold: t in (p.get("thresholds") or []),
                    )
                    results.append({
                        "accountId": account.id, "type": "threshold",
                        "window": wkey, "threshold": threshold, "sent": sent,
                    })

        # API spend threshold (usedUsd) & low balance threshold per recipient prefs.
        used_usd = win.get("usedUsd")
        if isinstance(used_usd, (int, float)):
            thresholds = sorted({
                p.get("spendThresholdUsd") for p in recipients_prefs.values()
                if isinstance(p.get("spendThresholdUsd"), (int, float))
            })
            for amount in thresholds:
                if used_usd >= amount:
                    key = f"spend:{wkey}:{amount:g}:{cycle}"
                    should, _ = _fire_state(
                        db, str(workspace.id), account,
                        alert_key=key, alert_type="spend_threshold", window_key=wkey,
                        threshold=float(amount), reset_at=int(resets_at) if resets_at else None,
                        details={"usedUsd": used_usd, "cycle": cycle},
                    )
                    if not should:
                        continue
                    sent = _emit(
                        db, workspace, account, recipients_prefs,
                        alert_type="spend_threshold",
                        title=f"{label}: API spend reached {_fmt_usd(float(used_usd))}",
                        message=(
                            f"{label} has spent {_fmt_usd(float(used_usd))} in the current {window_name} period"
                            + (f", reaching your {_fmt_usd(float(amount))} alert threshold." if amount else ".")
                        ),
                        priority="high" if amount and used_usd >= amount * 1.5 else "normal",
                        reason="usage_spend",
                        pref_check=lambda p, a=amount: isinstance(p.get("spendThresholdUsd"), (int, float)) and abs(float(p["spendThresholdUsd"]) - float(a)) < 1e-6,
                    )
                    results.append({"accountId": account.id, "type": "spend_threshold", "amount": amount, "sent": sent})

        # Persist seen state quietly for reset detection (never fires).
        new_details = {"resetsAt": resets_at, "usedPercent": used_f, "cycle": cycle}
        if seen is None:
            seen = UsageAlertState(
                workspace_id=str(workspace.id),
                account_id=account.id,
                alert_key=f"seen:{wkey}",
                alert_type="seen",
                window_key=wkey,
                details=new_details,
            )
            db.add(seen)
            db.flush()
        else:
            seen.details = new_details
            seen.window_key = wkey
        seen_windows[wkey] = {"usedPercent": used_f, "cycle": cycle}

    # --- credits / balance ------------------------------------------------
    credits = payload.get("credits")
    if isinstance(credits, dict):
        remaining = credits.get("remainingUsd")
        if not isinstance(remaining, (int, float)) and isinstance(credits.get("balance"), (int, float)) and credits.get("balanceCurrency") == "USD":
            remaining = credits.get("balance")
        if isinstance(remaining, (int, float)):
            thresholds = sorted({
                p.get("lowBalanceUsd") for p in recipients_prefs.values()
                if isinstance(p.get("lowBalanceUsd"), (int, float))
            })
            # A low balance is re-armed once the balance rises back above the
            # threshold; state key holds the last fired threshold.
            for amount in thresholds:
                if remaining <= amount:
                    key = f"low_balance:{amount:g}"
                    row = _get_state(db, account.id, key)
                    fired_at = aware(row.fired_at) if row else None
                    should = fired_at is None or (
                        row is not None and isinstance(row.details, dict) and row.details.get("armed") is True
                    )
                    if should:
                        _fire_state(
                            db, str(workspace.id), account,
                            alert_key=key, alert_type="low_balance",
                            threshold=float(amount),
                            details={"remainingUsd": remaining, "armed": False},
                        )
                        sent = _emit(
                            db, workspace, account, recipients_prefs,
                            alert_type="low_balance",
                            title=f"{label}: balance is {_fmt_usd(float(remaining))}",
                            message=f"{label} has {_fmt_usd(float(remaining))} remaining, at or below your {_fmt_usd(float(amount))} low-balance alert.",
                            priority="high",
                            reason="usage_spend",
                            pref_check=lambda p, a=amount: isinstance(p.get("lowBalanceUsd"), (int, float)) and abs(float(p["lowBalanceUsd"]) - float(a)) < 1e-6,
                        )
                        results.append({"accountId": account.id, "type": "low_balance", "remainingUsd": remaining, "sent": sent})
                else:
                    row = _get_state(db, account.id, key)
                    if row is not None:
                        row.fired_at = None
                        row.details = {"armed": True}

    # --- health: rate limit / auth expiry / connectivity ------------------
    health = payload.get("health") if isinstance(payload.get("health"), dict) else {}
    status = health.get("status") or snapshot.health_status or "connected"
    error_code = health.get("errorCode") or snapshot.error_code
    if status == "connected" and error_code is None:
        # Re-arm health alerts once the account recovers.
        for key in list((f"health:rate_limited", f"health:auth_expired", f"health:unreachable")):
            row = _get_state(db, account.id, key)
            if row is not None and row.fired_at is not None:
                row.fired_at = None
        return results
    retry_after = health.get("retryAfterSeconds")
    if status == "rate_limited" or error_code == "rate_limited":
        cooldown = timedelta(seconds=int(retry_after)) if isinstance(retry_after, (int, float)) and retry_after > 0 else timedelta(hours=1)
        should, _ = _fire_state(
            db, str(workspace.id), account,
            alert_key="health:rate_limited", alert_type="rate_limited",
            details={"status": status, "errorCode": error_code},
            cooldown=cooldown,
        )
        if should:
            title = f"{label}: rate limited"
            message = (
                (payload.get("rateLimitReached") or f"{label} reported a rate limit.")
                + (f" Retry after {int(retry_after)}s." if isinstance(retry_after, (int, float)) and retry_after > 0 else "")
            )
            sent = _emit(
                db, workspace, account, recipients_prefs,
                alert_type="rate_limited", title=title, message=str(message)[:300],
                priority="high", reason="usage_health",
                pref_check=lambda p: bool(p.get("rateLimit", True)),
            )
            results.append({"accountId": account.id, "type": "rate_limited", "sent": sent})
    elif status == "auth_expired" or error_code in ("auth_expired", "forbidden"):
        should, _ = _fire_state(
            db, str(workspace.id), account,
            alert_key="health:auth_expired", alert_type="auth_expired",
            details={"status": status, "errorCode": error_code},
            cooldown=timedelta(hours=24),
        )
        if should:
            sent = _emit(
                db, workspace, account, recipients_prefs,
                alert_type="auth_expired",
                title=f"{label}: sign-in expired",
                message=f"{label} credentials were rejected. Sign in again on the device to resume usage reporting.",
                priority="high", reason="usage_health",
                pref_check=lambda p: bool(p.get("authExpiry", True)),
            )
            results.append({"accountId": account.id, "type": "auth_expired", "sent": sent})
    elif status in ("unreachable", "unavailable") and error_code == "unreachable":
        should, _ = _fire_state(
            db, str(workspace.id), account,
            alert_key="health:unreachable", alert_type="unreachable",
            details={"status": status, "errorCode": error_code},
            cooldown=timedelta(hours=1),
        )
        if should:
            sent = _emit(
                db, workspace, account, recipients_prefs,
                alert_type="unreachable",
                title=f"{label}: usage sync failed",
                message=f"OpenAgents could not reach {label} to refresh usage. It will retry automatically.",
                priority="normal", reason="usage_health",
                pref_check=lambda p: bool(p.get("connectivity", True)),
            )
            results.append({"accountId": account.id, "type": "unreachable", "sent": sent})
    return results


def visible_recent_alerts(db: Session, workspace_id: str, account_ids: list[str], *, limit: int = 20) -> list[dict]:
    if not account_ids:
        return []
    rows = db.execute(
        select(UsageAlertState)
        .where(
            UsageAlertState.workspace_id == str(workspace_id),
            UsageAlertState.account_id.in_(account_ids),
            UsageAlertState.alert_type.in_(("threshold", "reset", "rate_limited", "auth_expired", "unreachable", "spend_threshold", "low_balance")),
            UsageAlertState.fired_at.isnot(None),
        )
        .order_by(UsageAlertState.fired_at.desc())
        .limit(limit)
    ).scalars().all()
    return [
        {
            "id": r.id,
            "accountId": r.account_id,
            "type": r.alert_type,
            "windowKey": r.window_key,
            "threshold": float(r.threshold) if r.threshold is not None else None,
            "resetAt": r.reset_at,
            "firedAt": iso(aware(r.fired_at)),
            "details": r.details or {},
        }
        for r in rows
    ]
