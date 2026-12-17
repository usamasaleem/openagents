# -*- coding: utf-8 -*-
"""DeepSeek balance adapter: GET /user/balance (reports credits, not quota %)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from app.services.usage.contracts import default_capabilities, normalize_snapshot, server_key_fingerprint
from app.services.usage.providers.base import UsageProviderAdapter, exception_snapshot, status_error_snapshot


def _num(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


class DeepSeekAdapter(UsageProviderAdapter):
    provider = "deepseek"
    default_base_url = "https://api.deepseek.com"

    def describe(self, credential: dict) -> dict:
        return {
            "account_fingerprint": server_key_fingerprint(self.provider, credential.get("api_key") or ""),
            "auth_kind": "api_key",
            "label": credential.get("label") or "DeepSeek",
            "source": "server",
        }

    async def fetch_snapshot(self, credential: dict) -> dict:
        api_key = credential.get("api_key") or ""
        base = self.base_url(credential)
        headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.get(f"{base}/user/balance", headers=headers)
                if resp.status_code >= 400:
                    return status_error_snapshot(self, resp)
                body = resp.json() if resp.content else {}
        except Exception as exc:
            return exception_snapshot(self, exc)

        infos = body.get("balance_infos") if isinstance(body, dict) else []
        infos = infos if isinstance(infos, list) else []
        picked = None
        for info in infos:
            if isinstance(info, dict) and str(info.get("currency", "")).upper() == "USD":
                picked = info
                break
        if picked is None and infos and isinstance(infos[0], dict):
            picked = infos[0]
        credits = None
        if picked:
            balance = _num(picked.get("total_balance"))
            currency = str(picked.get("currency") or "CNY").upper()
            credits = {
                "hasCredits": bool((balance or 0) > 0),
                "unlimited": False,
                "balance": balance,
                "balanceCurrency": currency,
                # Only total balance is exposed; keep the split out of quota fields.
                "remainingUsd": balance if currency == "USD" else None,
            }
        raw = {
            "observedAt": datetime.now(timezone.utc).isoformat(),
            "planType": "api",
            "credits": credits,
            "health": {"status": "connected", "errorCode": None if body.get("is_available", True) else "unreachable"},
            "capabilities": default_capabilities(self.provider, "api_key"),
            "unsupported": [
                {"metric": "subscription_windows", "reason": "not_exposed"},
                {"metric": "actual_cost", "reason": "not_exposed"},
                {"metric": "context_utilization", "reason": "not_exposed"},
            ],
        }
        return normalize_snapshot(raw, provider=self.provider, auth_kind="api_key", source="server")
