# -*- coding: utf-8 -*-
"""OpenRouter usage adapter: GET /api/v1/key + GET /api/v1/credits."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from app.services.usage.contracts import default_capabilities, normalize_snapshot, server_key_fingerprint
from app.services.usage.providers.base import UsageProviderAdapter, status_error_snapshot


def _num(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


class OpenRouterAdapter(UsageProviderAdapter):
    provider = "openrouter"
    default_base_url = "https://openrouter.ai/api/v1"

    def describe(self, credential: dict) -> dict:
        return {
            "account_fingerprint": server_key_fingerprint(self.provider, credential.get("api_key") or ""),
            "auth_kind": "api_key",
            "label": credential.get("label") or "OpenRouter",
            "source": "server",
        }

    async def fetch_snapshot(self, credential: dict) -> dict:
        api_key = credential.get("api_key") or ""
        base = self.base_url(credential)
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        auth_kind = "api_key"
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                key_resp = await client.get(f"{base}/key", headers=headers)
                if key_resp.status_code >= 400:
                    return status_error_snapshot(self, key_resp)
                key_body = key_resp.json() if key_resp.content else {}
                credits_body = None
                try:
                    credits_resp = await client.get(f"{base}/credits", headers=headers)
                    if credits_resp.status_code < 400 and credits_resp.content:
                        credits_body = credits_resp.json()
                except Exception:
                    credits_body = None
        except Exception as exc:
            from app.services.usage.providers.base import exception_snapshot
            return exception_snapshot(self, exc)

        key_data = key_body.get("data") if isinstance(key_body, dict) else {}
        key_data = key_data if isinstance(key_data, dict) else {}
        credits_data = credits_body.get("data") if isinstance(credits_body, dict) else {}
        credits_data = credits_data if isinstance(credits_data, dict) else {}

        windows = []
        limit = _num(key_data.get("limit"))
        remaining = _num(key_data.get("limit_remaining"))
        if limit is not None and limit > 0 and remaining is not None:
            used_percent = ((limit - remaining) / limit) * 100.0
            window = {
                "key": "key_limit",
                "label": "Key spend limit",
                "usedPercent": max(used_percent, 0.0),
                "usedUsd": _num(key_data.get("usage")),
                "limitUsd": limit,
                "limitRemainingUsd": max(remaining, 0.0),
                "period": key_data.get("limit_reset") or None,
            }
            windows.append(window)

        credits = None
        total_credits = _num(credits_data.get("total_credits"))
        total_usage = _num(credits_data.get("total_usage"))
        if total_credits is not None or total_usage is not None:
            remaining_usd = None
            if total_credits is not None and total_usage is not None:
                remaining_usd = total_credits - total_usage
            credits = {
                "hasCredits": bool(remaining_usd is not None and remaining_usd > 0),
                "unlimited": False,
                "balance": remaining_usd,
                "balanceCurrency": "USD",
                "totalCreditsUsd": total_credits,
                "totalUsageUsd": total_usage,
                "remainingUsd": remaining_usd,
            }

        is_free = bool(key_data.get("is_free_tier"))
        raw = {
            "observedAt": datetime.now(timezone.utc).isoformat(),
            "planType": "free" if is_free else "api",
            "accountLabelHint": key_data.get("label") or None,
            "windows": windows,
            "credits": credits,
            "health": {"status": "connected"},
            "capabilities": default_capabilities(self.provider, auth_kind),
            "unsupported": [
                {"metric": "subscription_windows", "reason": "not_exposed"},
                {"metric": "context_utilization", "reason": "not_exposed"},
            ],
        }
        snapshot = normalize_snapshot(raw, provider=self.provider, auth_kind=auth_kind, source="server")
        if key_data.get("hash"):
            snapshot["accountFingerprint"] = self._fingerprint_from_hash(str(key_data["hash"]))
        return snapshot

    def _fingerprint_from_hash(self, key_hash: str) -> str:
        from app.services.usage.contracts import account_fingerprint
        return account_fingerprint(self.provider, key_hash)
