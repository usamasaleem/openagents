# -*- coding: utf-8 -*-
"""Server-side usage provider adapters (for stored workspace ModelAccess keys)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from app.services.usage.contracts import (
    default_capabilities,
    normalize_snapshot,
    server_key_fingerprint,
)


class UsageProviderAdapter:
    provider = "custom"
    default_base_url: Optional[str] = None

    def matches(self, provider: str) -> bool:
        return provider == self.provider

    def base_url(self, credential: dict) -> str:
        return (credential.get("base_url") or self.default_base_url or "").rstrip("/")

    def describe(self, credential: dict) -> dict:
        api_key = credential.get("api_key") or ""
        return {
            "account_fingerprint": server_key_fingerprint(self.provider, api_key),
            "auth_kind": "api_key",
            "label": credential.get("label") or self.provider,
            "source": "server",
        }

    def error_snapshot(self, error_code: str, *, status: Optional[str] = None, retry_after: Optional[int] = None,
                       auth_kind: str = "api_key") -> dict:
        health = {"status": status or ("rate_limited" if error_code == "rate_limited" else
                                       "auth_expired" if error_code in ("auth_expired", "forbidden") else
                                       "unreachable" if error_code == "unreachable" else "unavailable"),
                  "errorCode": error_code}
        if retry_after is not None:
            health["retryAfterSeconds"] = retry_after
        raw = {
            "observedAt": datetime.now(timezone.utc).isoformat(),
            "health": health,
            "capabilities": default_capabilities(self.provider, auth_kind),
            "unsupported": [{"metric": "subscription_windows", "reason": "not_exposed"}],
        }
        return normalize_snapshot(raw, provider=self.provider, auth_kind=auth_kind, source="server")

    async def fetch_snapshot(self, credential: dict) -> dict:  # pragma: no cover - interface
        raise NotImplementedError


def status_error_snapshot(adapter: UsageProviderAdapter, response: httpx.Response) -> dict:
    status = response.status_code
    retry_after = None
    if status == 429:
        try:
            retry_after = int(response.headers.get("Retry-After", "")) if response.headers.get("Retry-After") else None
        except ValueError:
            retry_after = None
        return adapter.error_snapshot("rate_limited", status="rate_limited", retry_after=retry_after)
    if status in (401, 403):
        return adapter.error_snapshot("auth_expired", status="auth_expired")
    return adapter.error_snapshot("unreachable", status="unreachable")


def exception_snapshot(adapter: UsageProviderAdapter, exc: Exception) -> dict:
    if isinstance(exc, httpx.TimeoutException):
        return adapter.error_snapshot("unreachable", status="unreachable")
    return adapter.error_snapshot("unreachable", status="unreachable")


async def get_json(client: httpx.AsyncClient, url: str, headers: dict) -> Any:
    response = await client.get(url, headers=headers)
    response.raise_for_status()
    return response.json()
