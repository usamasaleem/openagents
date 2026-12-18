# -*- coding: utf-8 -*-
"""Muzmesh: when a typed address fails, suggest the site the person probably meant.

People say "landbook"; the site is land-book.com. Free and offline apart from
DNS: try www., split the name into two dictionary words with a hyphen, and drop
hyphens, over a few common endings. Only addresses that resolve are returned.
"""

import asyncio
import os
import socket
from functools import lru_cache
from typing import Optional
from urllib.parse import urlparse

WORDS_FILE = os.environ.get("MUZMESH_WORDS_FILE", "/usr/share/dict/words")
ENDINGS = ("com", "io", "co", "app", "net", "org", "ai", "dev")
FAILURES = ("ERR_TUNNEL_CONNECTION_FAILED", "ERR_NAME_NOT_RESOLVED", "ERR_CONNECTION", "chrome-error://")


def failed(text: Optional[str]) -> bool:
    return any(marker in (text or "") for marker in FAILURES)


@lru_cache(maxsize=1)
def _words() -> frozenset:
    try:
        with open(WORDS_FILE, encoding="utf-8", errors="ignore") as handle:
            return frozenset(w.strip().lower() for w in handle if 2 < len(w.strip()) < 15 and w.strip().isalpha())
    except OSError:
        return frozenset()


def candidates(url: str) -> list[str]:
    host = (urlparse(url if "//" in url else f"//{url}").hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    label, _, ending = host.rpartition(".")
    if not label:
        return []
    names = [label]
    if "-" in label:
        names.append(label.replace("-", ""))
    else:
        words = _words()
        names += [f"{label[:i]}-{label[i:]}" for i in range(3, len(label) - 2)
                  if label[:i] in words and label[i:] in words]
    endings = [ending] + [e for e in ENDINGS if e != ending]
    found = []
    for end in endings:
        for name in names:
            candidate = f"{name}.{end}"
            if candidate != host and candidate not in found:
                found.append(candidate)
    return found[:40]


async def _resolves(host: str) -> bool:
    try:
        await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM), 3)
        return True
    except (OSError, asyncio.TimeoutError):
        return False


async def suggest(url: str, limit: int = 3) -> list[str]:
    options = candidates(url)
    results = await asyncio.gather(*(_resolves(h) for h in options))
    live = [h for h, ok in zip(options, results) if ok]
    # Prefer the closest spelling, and one address per site.
    seen, out = set(), []
    for host in live:
        bare = host[4:] if host.startswith("www.") else host
        if bare not in seen:
            seen.add(bare)
            out.append(f"https://{bare}")
    return out[:limit]


def hint(url: str, options: list[str]) -> str:
    if not options:
        return (f"{url} did not load. The address may be wrong: run WebSearch for the site's name, "
                "pick the official address and open that. Do not give up after one failure.")
    return (f"{url} did not load. Did the person mean {', '.join(options)}? "
            "Open the most likely one now and tell them which address you used.")
