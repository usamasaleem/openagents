# -*- coding: utf-8 -*-
"""Verify a Cloudflare Access login token.

Cloudflare Access sits in front of the public hostname and signs every request
it lets through with an RS256 JWT (header ``Cf-Access-Jwt-Assertion``). We trust
nothing but a token that verifies against the team's published keys, was issued
for *this* Access application (``aud``) and has not expired.

Configuration (environment, all optional; unset = the feature is off):
- MUZMESH_CF_ACCESS_TEAM_DOMAIN  e.g. ``muzmesh.cloudflareaccess.com``
- MUZMESH_CF_ACCESS_AUD          the application's AUD tag
- MUZMESH_ALLOWED_EMAILS         optional comma list; a second lock behind the Access policy
"""
from __future__ import annotations

import logging
import os
from typing import Optional

logger = logging.getLogger(__name__)

_clients: dict[str, object] = {}


def team_domain() -> str:
    return os.environ.get("MUZMESH_CF_ACCESS_TEAM_DOMAIN", "").strip().lower().removeprefix("https://").rstrip("/")


def audience() -> str:
    return os.environ.get("MUZMESH_CF_ACCESS_AUD", "").strip()


def enabled() -> bool:
    return bool(team_domain() and audience())


def allowed_emails() -> set[str]:
    return {e.strip().lower() for e in os.environ.get("MUZMESH_ALLOWED_EMAILS", "").split(",") if e.strip()}


def _signing_key(token: str):
    import jwt

    url = f"https://{team_domain()}/cdn-cgi/access/certs"
    client = _clients.get(url)
    if client is None:
        client = _clients[url] = jwt.PyJWKClient(url, cache_keys=True, lifespan=3600, timeout=10)
    return client.get_signing_key_from_jwt(token).key


def verify(token: str) -> Optional[dict]:
    """Return {"email", "display_name"} for a valid Access token, else None. Never raises."""
    if not enabled() or not token:
        return None
    try:
        import jwt

        claims = jwt.decode(
            token,
            _signing_key(token),
            algorithms=["RS256"],
            audience=audience(),
            issuer=f"https://{team_domain()}",
            options={"require": ["exp", "iss", "aud", "email"]},
        )
    except Exception as e:
        logger.warning("cloudflare access: token rejected (%s)", type(e).__name__)
        return None
    email = str(claims.get("email") or "").strip().lower()
    if not email or "@" not in email:
        return None
    allow = allowed_emails()
    if allow and email not in allow:
        logger.warning("cloudflare access: %s is not on MUZMESH_ALLOWED_EMAILS", email)
        return None
    return {"email": email, "display_name": None}
