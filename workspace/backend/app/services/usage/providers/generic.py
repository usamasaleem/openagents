# -*- coding: utf-8 -*-
"""Fallback adapter for OpenAI-compatible providers without a usage/balance API."""

from __future__ import annotations

from datetime import datetime, timezone

from app.services.usage.contracts import default_capabilities, normalize_snapshot
from app.services.usage.providers.base import UsageProviderAdapter


class GenericAdapter(UsageProviderAdapter):
    provider = "custom"

    def matches(self, provider: str) -> bool:
        return True

    def describe(self, credential: dict) -> dict:
        provider = credential.get("provider") or "custom"
        from app.services.usage.contracts import server_key_fingerprint
        return {
            "account_fingerprint": server_key_fingerprint(provider, credential.get("api_key") or ""),
            "auth_kind": "api_key",
            "label": credential.get("label") or provider,
            "source": "server",
            "provider": provider,
        }

    async def fetch_snapshot(self, credential: dict) -> dict:
        provider = credential.get("provider") or "custom"
        auth_kind = "api_key"
        unsupported = [
            {"metric": "subscription_windows", "reason": "not_exposed"},
            {"metric": "credits", "reason": "not_exposed"},
            {"metric": "actual_cost", "reason": "requires_admin_key"},
            {"metric": "context_utilization", "reason": "not_exposed"},
        ]
        raw = {
            "observedAt": datetime.now(timezone.utc).isoformat(),
            "health": {"status": "unavailable"},
            "capabilities": default_capabilities("custom", auth_kind),
            "unsupported": unsupported,
        }
        return normalize_snapshot(raw, provider=provider if provider in ("claude_code", "openrouter", "deepseek") else "custom",
                                  auth_kind=auth_kind, source="server")
