# -*- coding: utf-8 -*-
"""Normalized contracts for AI usage & model monitoring.

Two data planes share these shapes and are never blended:

* ProviderSnapshot — provider/CLI-reported account state (quota windows,
  credits, plan, health). Absence is represented by null + a reason in
  ``unsupported``; no metric is ever defaulted to zero.
* UsageActivityEvent — additive locally-recorded activity (tokens, estimated
  or provider-reported cost, model, context). Never used as quota truth.

Every credential stays on the device or in the existing server-side
ModelAccess row. This module only accepts/serializes normalized numbers and
sanitized labels.
"""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

PROVIDERS = ("claude_code", "codex", "opencode", "openrouter", "deepseek", "custom")
AUTH_KINDS = ("subscription_cli", "api_key", "admin_api", "unknown")
VISIBILITIES = ("private", "workspace", "admins")
SCOPES = ("personal", "workspace")
EVENT_SOURCES = ("provider_stream", "local_history", "openagents_run")
COST_KINDS = ("estimated", "provider_reported", "included")
HEALTH_STATUSES = ("connected", "stale", "rate_limited", "auth_expired", "unreachable", "unavailable")
ERROR_CODES = (
    "auth_expired", "rate_limited", "unreachable", "not_exposed",
    "requires_admin_key", "requires_active_session", "not_supported_by_auth_mode",
    "invalid_response", "parse_error", "forbidden",
)

# Window keys we understand. Anything else is passed through sanitized under
# "custom:<id>" so new provider buckets never get dropped or mis-mapped.
WINDOW_KEYS = {"five_hour", "seven_day", "primary", "secondary", "key_limit", "spend_limit", "individual_limit"}

_METRICS = (
    "model", "model_version", "effective_effort", "context_window",
    "context_utilization", "tokens", "session_duration", "estimated_cost",
    "actual_cost", "subscription_windows", "credits", "health",
)


def account_fingerprint(provider: str, raw_identity: str) -> str:
    """One-way stable account identity. Never reversible to a credential/token."""
    material = f"{provider}:{(raw_identity or '').strip()}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()[:32]


def server_key_fingerprint(provider: str, api_key: str) -> str:
    return account_fingerprint(provider, hashlib.sha256((api_key or "").encode("utf-8")).hexdigest())


def _clean_text(value: Any, limit: int = 120) -> Optional[str]:
    if value is None:
        return None
    text = re.sub(r"[\x00-\x1f\x7f]+", " ", str(value)).strip()
    return text[:limit] or None


def _clean_float(value: Any, *, lo: Optional[float] = None, hi: Optional[float] = None) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if num != num or num in (float("inf"), float("-inf")):
        return None
    if lo is not None and num < lo:
        return None
    if hi is not None and num > hi:
        return None
    return round(num, 4)


def _clean_int(value: Any, *, lo: Optional[int] = 0, hi: Optional[int] = None) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = int(value)
    except (TypeError, ValueError):
        return None
    if lo is not None and num < lo:
        return None
    if hi is not None and num > hi:
        return None
    return num


def _clean_bool(value: Any) -> Optional[bool]:
    return value if isinstance(value, bool) else None


def parse_dt(value: Any) -> Optional[datetime]:
    """Parse ISO string / epoch seconds / epoch ms into aware UTC datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        seconds = float(value)
        if seconds > 10_000_000_000:  # milliseconds
            seconds /= 1000.0
        try:
            return datetime.fromtimestamp(seconds, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            return None
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return parse_dt(float(text)) if re.fullmatch(r"-?\d+(\.\d+)?", text) else None
    return None


def iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).isoformat()


def normalize_window(raw: Any) -> Optional[dict]:
    if not isinstance(raw, dict):
        return None
    key = _clean_text(raw.get("key"), 60) or ""
    if not key:
        return None
    if key not in WINDOW_KEYS:
        key = f"custom:{key}"
    out = {
        "key": key,
        "label": _clean_text(raw.get("label"), 80),
        "usedPercent": _clean_float(raw.get("usedPercent"), lo=0, hi=100000),
        "resetsAt": _clean_int(raw.get("resetsAt"), lo=0, hi=10_000_000_000),
        "windowMinutes": _clean_int(raw.get("windowMinutes"), lo=0, hi=10_000_000),
        "usedUsd": _clean_float(raw.get("usedUsd"), lo=0),
        "limitUsd": _clean_float(raw.get("limitUsd"), lo=0),
        "limitRemainingUsd": _clean_float(raw.get("limitRemainingUsd"), lo=0),
        "period": _clean_text(raw.get("period"), 20),
        "observedAt": iso(parse_dt(raw.get("observedAt"))),   # when the provider last reported this window
        "source": "provider",
    }
    # A window with no actual number is not a metric.
    if all(out[k] is None for k in ("usedPercent", "usedUsd", "limitUsd", "limitRemainingUsd")):
        return None
    return out


def normalize_capabilities(raw: Any) -> dict:
    out = {m: {"status": "unavailable", "reason": "not_exposed"} for m in _METRICS}
    if isinstance(raw, dict):
        for metric, value in raw.items():
            if metric not in _METRICS:
                continue
            if isinstance(value, str):
                status, reason = value, None
            elif isinstance(value, dict):
                status, reason = value.get("status"), value.get("reason")
            else:
                continue
            if status not in ("reported", "local", "unavailable"):
                continue
            entry = {"status": status}
            if status == "unavailable":
                entry["reason"] = reason if reason in ERROR_CODES else "not_exposed"
            out[metric] = entry
    return out


# Capabilities each provider adapter can honestly claim. The connector may
# narrow these per account (e.g. API-key auth has no subscription windows),
# but never widen them.
CAPABILITIES: dict[str, dict[str, str]] = {
    "claude_code": {
        "model": "reported", "model_version": "reported", "effective_effort": "reported",
        "context_window": "reported", "context_utilization": "reported", "tokens": "reported",
        "session_duration": "local", "estimated_cost": "local", "actual_cost": "unavailable",
        "subscription_windows": "reported", "credits": "unavailable", "health": "local",
    },
    "codex": {
        "model": "reported", "model_version": "reported", "effective_effort": "local",
        "context_window": "unavailable", "context_utilization": "unavailable", "tokens": "local",
        "session_duration": "local", "estimated_cost": "local", "actual_cost": "unavailable",
        "subscription_windows": "reported", "credits": "reported", "health": "local",
    },
    "opencode": {
        "model": "reported", "model_version": "reported", "effective_effort": "local",
        "context_window": "unavailable", "context_utilization": "unavailable", "tokens": "local",
        "session_duration": "local", "estimated_cost": "local", "actual_cost": "unavailable",
        "subscription_windows": "unavailable", "credits": "unavailable", "health": "local",
    },
    "openrouter": {
        "model": "reported", "model_version": "unavailable", "effective_effort": "local",
        "context_window": "unavailable", "context_utilization": "unavailable", "tokens": "local",
        "session_duration": "local", "estimated_cost": "local", "actual_cost": "reported",
        "subscription_windows": "unavailable", "credits": "reported", "health": "reported",
    },
    "deepseek": {
        "model": "reported", "model_version": "unavailable", "effective_effort": "local",
        "context_window": "unavailable", "context_utilization": "unavailable", "tokens": "local",
        "session_duration": "local", "estimated_cost": "local", "actual_cost": "unavailable",
        "subscription_windows": "unavailable", "credits": "reported", "health": "reported",
    },
    "custom": {
        "model": "reported", "model_version": "unavailable", "effective_effort": "local",
        "context_window": "unavailable", "context_utilization": "unavailable", "tokens": "local",
        "session_duration": "local", "estimated_cost": "local", "actual_cost": "unavailable",
        "subscription_windows": "unavailable", "credits": "unavailable", "health": "local",
    },
}


def default_capabilities(provider: str, auth_kind: str = "unknown") -> dict:
    base = dict(CAPABILITIES.get(provider, CAPABILITIES["custom"]))
    if provider == "claude_code":
        if auth_kind == "api_key":
            base["subscription_windows"] = "unavailable"
            base["effective_effort"] = "local"
            base["context_window"] = "local"
            base["context_utilization"] = "local"
        base["actual_cost"] = "unavailable"
        base["credits"] = "unavailable"
    if provider == "codex" and auth_kind == "api_key":
        base["subscription_windows"] = "unavailable"
        base["credits"] = "unavailable"
    out = {}
    for metric, status in base.items():
        entry = {"status": status}
        if status == "unavailable":
            if metric == "subscription_windows" and provider in ("claude_code", "codex") and auth_kind == "api_key":
                entry["reason"] = "not_supported_by_auth_mode"
            elif metric == "actual_cost" and provider != "openrouter":
                entry["reason"] = "requires_admin_key"
            else:
                entry["reason"] = "not_exposed"
        out[metric] = entry
    return out


def normalize_snapshot(raw: Any, *, provider: str, auth_kind: str = "unknown", source: str = "connector") -> dict:
    """Sanitize an untrusted snapshot payload into the normalized shape."""
    raw = raw if isinstance(raw, dict) else {}
    windows = []
    seen = set()
    for item in raw.get("windows") or []:
        win = normalize_window(item)
        if win and win["key"] not in seen:
            seen.add(win["key"])
            windows.append(win)
    credits = None
    raw_credits = raw.get("credits")
    if isinstance(raw_credits, dict):
        credits = {
            "hasCredits": _clean_bool(raw_credits.get("hasCredits")),
            "unlimited": _clean_bool(raw_credits.get("unlimited")),
            "balance": _clean_float(raw_credits.get("balance")),
            "balanceCurrency": _clean_text(raw_credits.get("balanceCurrency"), 12),
            "totalCreditsUsd": _clean_float(raw_credits.get("totalCreditsUsd"), lo=0),
            "totalUsageUsd": _clean_float(raw_credits.get("totalUsageUsd"), lo=0),
            "remainingUsd": _clean_float(raw_credits.get("remainingUsd")),
            "source": "provider",
        }
        if all(v is None for k, v in credits.items() if k not in ("source",)):
            credits = None
    health_raw = raw.get("health") if isinstance(raw.get("health"), dict) else {}
    error_code = _clean_text(health_raw.get("errorCode"), 40)
    if error_code not in ERROR_CODES:
        error_code = None
    window_error = _clean_text(raw.get("errorCode"), 40)
    if error_code is None and window_error in ERROR_CODES:
        error_code = window_error
    status = _clean_text(health_raw.get("status"), 30) or _clean_text(raw.get("status"), 30)
    if status not in HEALTH_STATUSES:
        status = "auth_expired" if error_code in ("auth_expired", "forbidden") else (
            "rate_limited" if error_code == "rate_limited" else (
                "unreachable" if error_code == "unreachable" else "connected"))
    unsupported = []
    for item in raw.get("unsupported") or []:
        if not isinstance(item, dict):
            continue
        metric = _clean_text(item.get("metric"), 60)
        reason = _clean_text(item.get("reason"), 60)
        if metric:
            unsupported.append({"metric": metric, "reason": reason if reason in ERROR_CODES else "not_exposed"})
    caps = raw.get("capabilities")
    capabilities = normalize_capabilities(caps) if isinstance(caps, dict) else default_capabilities(provider, auth_kind)
    observed = parse_dt(raw.get("observedAt"))
    if observed is None:
        observed = datetime.now(timezone.utc)
    live_raw = raw.get("liveSession") if isinstance(raw.get("liveSession"), dict) else None
    live = None
    if live_raw:
        live_ctx = live_raw.get("context") if isinstance(live_raw.get("context"), dict) else {}
        live_effort = live_raw.get("reasoningEffort") if isinstance(live_raw.get("reasoningEffort"), dict) else {}
        live_cost = live_raw.get("cost") if isinstance(live_raw.get("cost"), dict) else {}
        live = {
            "sessionId": _clean_text(live_raw.get("sessionId"), 160),
            "agentName": _clean_text(live_raw.get("agentName"), 120),
            "modelId": _clean_text(live_raw.get("modelId"), 120),
            "modelVersion": _clean_text(live_raw.get("modelVersion"), 80),
            "modelReported": _clean_bool(live_raw.get("modelReported")),
            "reasoningEffortConfigured": _clean_text(live_effort.get("configured"), 30),
            "reasoningEffortEffective": _clean_text(live_effort.get("effective"), 30),
            "effortSource": _clean_text(live_effort.get("source"), 30),
            "contextWindowSize": _clean_int(live_ctx.get("windowSize"), lo=0, hi=10**10),
            "contextUsedTokens": _clean_int(live_ctx.get("usedTokens"), lo=0, hi=10**10),
            "contextUsedPercent": _clean_float(live_ctx.get("usedPercent"), lo=0, hi=100),
            "durationMs": _clean_int(live_raw.get("durationMs"), lo=0, hi=10**12),
            "costEstimatedUsd": _clean_float(live_cost.get("amountUsd"), lo=0, hi=1_000_000),
            "costKind": _clean_text(live_cost.get("kind"), 30),
            "observedAt": iso(parse_dt(live_raw.get("observedAt")) or observed),
        }
        if live["costKind"] not in COST_KINDS:
            live["costKind"] = None
        if all(v is None for k, v in live.items() if k != "observedAt"):
            live = None
    out = {
        "provider": provider,
        "authKind": auth_kind,
        "source": source,
        "observedAt": iso(observed),
        "sourceVersion": _clean_text(raw.get("sourceVersion"), 60),
        "planType": _clean_text(raw.get("planType"), 60),
        "accountLabelHint": _clean_text(raw.get("accountLabelHint"), 80),
        "windows": windows,
        "credits": credits,
        "rateLimitReached": _clean_text(raw.get("rateLimitReached"), 80),
        "health": {
            "status": status,
            "errorCode": error_code,
            "retryAfterSeconds": _clean_int(health_raw.get("retryAfterSeconds"), lo=0, hi=86400),
        },
        "unsupported": unsupported[:20],
        "capabilities": capabilities,
        "liveSession": live,
    }
    return out


def max_event_batch() -> int:
    return 500


def normalize_event(raw: Any, *, device_id: str, provider_default: str = "custom") -> Optional[dict]:
    """Validate one activity event from a connector. Returns None when unusable."""
    if not isinstance(raw, dict):
        return None
    provider = _clean_text(raw.get("provider"), 40) or provider_default
    if provider not in PROVIDERS:
        provider = "custom"
    external_id = _clean_text(raw.get("externalEventId"), 160)
    if not external_id:
        return None
    occurred = parse_dt(raw.get("occurredAt"))
    if occurred is None:
        return None
    source = _clean_text(raw.get("source"), 30)
    if source not in EVENT_SOURCES:
        source = "local_history"
    model_id = _clean_text(raw.get("model"), 120)
    if isinstance(raw.get("model"), dict):
        model_id = _clean_text(raw["model"].get("id"), 120)
    cost = raw.get("cost") if isinstance(raw.get("cost"), dict) else {}
    cost_amount = _clean_float(cost.get("amountUsd"), lo=0, hi=1_000_000)
    cost_kind = _clean_text(cost.get("kind"), 30)
    if cost_kind not in COST_KINDS:
        cost_kind = None
    if cost_amount is None:
        cost_kind = None
    tokens = raw.get("tokens") if isinstance(raw.get("tokens"), dict) else {}
    context = raw.get("context") if isinstance(raw.get("context"), dict) else {}
    effort = raw.get("reasoningEffort") if isinstance(raw.get("reasoningEffort"), dict) else {}
    fp = _clean_text(raw.get("accountFingerprint"), 64)
    return {
        "provider": provider,
        "account_fingerprint": fp,
        "device_id": _clean_text(device_id, 80) or "unknown",
        "agent_name": _clean_text(raw.get("agentName"), 120),
        "project_key": _clean_text(raw.get("projectKey"), 160),
        "project_label": _clean_text(raw.get("projectLabel"), 160),
        "session_id": _clean_text(raw.get("sessionId"), 160),
        "external_event_id": external_id,
        "occurred_at": occurred,
        "model_id": model_id,
        "model_reported": bool(raw.get("modelReported")) if isinstance(raw.get("model"), dict) or "modelReported" in raw else False,
        "reasoning_effort_configured": _clean_text(effort.get("configured"), 30),
        "reasoning_effort_effective": _clean_text(effort.get("effective"), 30),
        "effort_source": _clean_text(effort.get("source"), 30),
        "input_tokens": _clean_int(tokens.get("input"), lo=0, hi=10**12),
        "output_tokens": _clean_int(tokens.get("output"), lo=0, hi=10**12),
        "cached_read_tokens": _clean_int(tokens.get("cachedRead"), lo=0, hi=10**12),
        "cache_write_tokens": _clean_int(tokens.get("cacheWrite"), lo=0, hi=10**12),
        "reasoning_tokens": _clean_int(tokens.get("reasoning"), lo=0, hi=10**12),
        "context_window_size": _clean_int(context.get("windowSize"), lo=0, hi=10**10),
        "context_used_tokens": _clean_int(context.get("usedTokens"), lo=0, hi=10**10),
        "context_used_percent": _clean_float(context.get("usedPercent"), lo=0, hi=100),
        "duration_ms": _clean_int(raw.get("durationMs"), lo=0, hi=10**12),
        "cost_amount_usd": cost_amount,
        "cost_kind": cost_kind,
        "cost_source": _clean_text(cost.get("source"), 60),
        "source": source,
    }


def clean_label(value: Any, limit: int = 120) -> Optional[str]:
    return _clean_text(value, limit)


def iter_visible_filter(accounts: Iterable[Any], viewer_email: Optional[str], is_admin: bool, include_private_own: bool = True):
    """Generator helper kept for callers that prefer Python-side filtering."""
    for account in accounts:
        vis = account.visibility or "private"
        owner = (account.owner_email or "").strip().lower()
        if vis == "workspace":
            yield account
        elif vis == "admins":
            if is_admin or (include_private_own and viewer_email and owner == viewer_email):
                yield account
        elif viewer_email and owner == viewer_email:
            yield account
