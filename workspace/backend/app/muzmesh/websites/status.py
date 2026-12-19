# -*- coding: utf-8 -*-
"""
Is each address up, and what changed recently.

- Up: one GET to the address, no redirects followed (a sign-in redirect still
  means the site answers). Only https and only public hosts, so a stored
  address can't be used to reach this server's private network.
- Recent changes: the last commits on the repo's default branch from GitHub's
  public API. Private repos need GITHUB_TOKEN on the server (read-only is
  enough); without it they show as "not readable".

Results are cached for a few minutes per address so the page stays fast and
GitHub's anonymous limit (60 an hour) isn't reached.
"""

import asyncio
import ipaddress
import os
import socket
import time
from typing import Optional
from urllib.parse import urlparse

import httpx

TTL = 300
_cache: dict[str, tuple[float, dict]] = {}


def _cached(key: str) -> Optional[dict]:
    hit = _cache.get(key)
    return hit[1] if hit and time.time() - hit[0] < TTL else None


def _keep(key: str, value: dict) -> dict:
    if len(_cache) > 500:
        _cache.clear()
    _cache[key] = (time.time(), value)
    return value


async def _public(host: str) -> bool:
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except OSError:
        return False
    addresses = {ipaddress.ip_address(i[4][0]) for i in infos}
    return bool(addresses) and all(a.is_global for a in addresses)


async def check(url: Optional[str]) -> Optional[dict]:
    """{up, code, ms} or None when there is no address."""
    if not url:
        return None
    if hit := _cached("u:" + url):
        return hit
    host = urlparse(url).hostname or ""
    if urlparse(url).scheme != "https" or not await _public(host):
        return _keep("u:" + url, {"up": False, "code": None, "ms": None, "problem": "not reachable"})
    started = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=8, follow_redirects=False) as client:
            r = await client.get(url, headers={"User-Agent": "MuzMesh-Websites/1"})
        result = {"up": r.status_code < 400 or r.status_code in (401, 403), "code": r.status_code,
                  "ms": int((time.monotonic() - started) * 1000)}
    except httpx.HTTPError:
        result = {"up": False, "code": None, "ms": None, "problem": "no answer"}
    return _keep("u:" + url, result)


async def changes(repo: Optional[str], limit: int = 5) -> Optional[dict]:
    """{ok, items:[{message, author, at, url}]} or None without a repo."""
    if not repo:
        return None
    if hit := _cached("r:" + repo):
        return hit
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "MuzMesh-Websites/1"}
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        # A renamed or moved repo answers 301 to its new home on api.github.com.
        async with httpx.AsyncClient(timeout=8, follow_redirects=True, max_redirects=3) as client:
            r = await client.get(f"https://api.github.com/repos/{repo}/commits",
                                 params={"per_page": limit}, headers=headers)
    except httpx.HTTPError:
        return {"ok": False, "items": [], "problem": "GitHub did not answer"}
    if r.status_code == 404:
        return _keep("r:" + repo, {"ok": False, "items": [], "problem": "not readable"})
    if r.status_code != 200:
        return {"ok": False, "items": [], "problem": "GitHub limit reached, try later"}
    items = []
    for c in r.json()[:limit]:
        info = c.get("commit") or {}
        items.append({
            "message": (info.get("message") or "").splitlines()[0][:140] if info.get("message") else "",
            "author": ((c.get("author") or {}).get("login") or (info.get("author") or {}).get("name") or "")[:60],
            "at": (info.get("author") or {}).get("date"),
            "url": c.get("html_url"),
        })
    return _keep("r:" + repo, {"ok": True, "items": items})
