# -*- coding: utf-8 -*-
"""
The shared core of the AG-UI and A2A endpoints: send one message to an agent
and watch its answer come back.

It calls this same app in process (no network port) with the caller's own
credentials, so every normal check applies: the caller sees only what its
token or sign-in allows, and the message goes through the usual pipeline.

`run_turn` yields small dicts:
  {"kind": "step", "text": "Bash > ls"}   a tool call or progress note
  {"kind": "done", "text": "..."}         the final answer
  {"kind": "error", "text": "..."}        the agent failed, or did not answer in time
"""

import asyncio
import re
import time
from typing import AsyncIterator, Optional

import httpx

POLL_SECONDS = 1.0
DEFAULT_TIMEOUT = 600
AGENT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
_PASS_HEADERS = ("x-workspace-token", "authorization")


def valid_agent(name: str) -> bool:
    return bool(AGENT.match(name or ""))


def caller_headers(request) -> dict:
    return {k: v for k, v in request.headers.items() if k.lower() in _PASS_HEADERS}


def client_for(app, headers: dict) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://muzmesh.internal",
                             headers=headers, timeout=30)


async def agent_status(client: httpx.AsyncClient, network: str, agent: str) -> Optional[dict]:
    """The agent's availability, or None when this workspace has no such agent."""
    r = await client.get(f"/v1/agents/{agent}/availability", params={"network": network})
    body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    return body.get("data") if r.status_code == 200 and body.get("code") == 0 else None


async def run_turn(client: httpx.AsyncClient, network: str, agent: str, text: str,
                   sender: str = "ag-ui-client", timeout: float = DEFAULT_TIMEOUT) -> AsyncIterator[dict]:
    source = f"human:{sender}"
    posted = await client.post("/v1/events", json={
        "type": "workspace.message.posted", "source": source, "target": f"openagents:{agent}",
        "visibility": "direct", "network": network,
        "payload": {"content": text, "sender_type": "human", "sender_id": sender, "sender_name": sender},
        "metadata": {"target_agents": [agent]},
    })
    body = posted.json() if posted.status_code == 200 else {}
    event_id = (body.get("data") or {}).get("id")
    if not event_id or body.get("code") != 0:
        yield {"kind": "error", "text": body.get("message") or "The message could not be sent"}
        return

    seen: set[str] = set()
    cursor = event_id
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        await asyncio.sleep(POLL_SECONDS)
        r = await client.get("/v1/events", params={
            "network": network, "target": source, "after": cursor, "limit": 100, "type": "workspace.message"})
        events = ((r.json().get("data") or {}).get("events") or []) if r.status_code == 200 else []
        for event in events:
            cursor = event.get("id") or cursor
            if event["id"] in seen or event.get("source") != f"openagents:{agent}":
                continue
            seen.add(event["id"])
            payload, meta = event.get("payload") or {}, event.get("metadata") or {}
            content = str(payload.get("content") or "")
            kind = meta.get("status_kind")
            if kind in ("completed", "error"):
                if meta.get("in_reply_to") not in (None, event_id):
                    continue  # an answer to some other message
                yield {"kind": "done" if kind == "completed" else "error", "text": content}
                return
            if payload.get("message_type") in ("status", "thinking") and content and content != "thinking...":
                yield {"kind": "step", "text": content}
    yield {"kind": "error", "text": f"{agent} did not answer in {int(timeout)} seconds"}
