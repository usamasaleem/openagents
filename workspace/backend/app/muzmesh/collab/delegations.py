"""Delegations derived from a thread's messages; nothing extra is stored.

A delegation is an agent message that woke another agent: a `workspace_handoff`,
or an explicit @mention. The connector's final reply carries `in_reply_to` (the
message that woke it) and `status_kind`, which is how a delegation finishes. A
person's request is shown as the root when an agent delegated while serving it.
"""
import os
import time

from sqlalchemy import select

from app.models import EventRecord

MESSAGE = "workspace.message.posted"
CONTROL = "workspace.agent.control"
NOBODY = "__no_response__"
HISTORY = 400


def number(name: str, default: int) -> int:
    """A non-negative integer setting; 0 turns a limit off."""
    try:
        return max(0, int(os.environ.get(name, default)))
    except ValueError:
        return default


def woken(metadata) -> list:
    return [t for t in (metadata or {}).get("target_agents") or [] if t != NOBODY]


def is_chat(payload) -> bool:
    return ((payload or {}).get("message_type") or "chat") == "chat"


def messages(db, workspace_id: str, channel_name: str, limit: int = HISTORY) -> list:
    rows = db.scalars(select(EventRecord).where(
        EventRecord.network_id == workspace_id,
        EventRecord.target == f"channel/{channel_name}",
        EventRecord.type == MESSAGE,
    ).order_by(EventRecord.timestamp.desc(), EventRecord.id.desc()).limit(limit)).all()
    return [e for e in reversed(rows) if is_chat(e.payload)]


def _stops(db, workspace_id: str, channel_name: str, since: int) -> list:
    rows = db.execute(select(EventRecord.timestamp, EventRecord.payload).where(
        EventRecord.network_id == workspace_id,
        EventRecord.type == CONTROL,
        EventRecord.timestamp >= since,
    ).order_by(EventRecord.timestamp.desc()).limit(200)).all()
    return [ts for ts, p in rows
            if (p or {}).get("action") == "stop" and (p or {}).get("channel") in (None, "", channel_name)]


def _excerpt(value, size: int = 200):
    text = " ".join(str(value or "").split())
    return (text[:size] + "…" if len(text) > size else text) or None


def _entry(event, sender, to, request, parent, depth, handoff=None):
    handoff = handoff or {}
    minutes = handoff.get("deadline_minutes")
    if not isinstance(minutes, (int, float)) or not 0 < minutes <= 10080:
        minutes = number("MUZMESH_DELEGATION_DEADLINE_MINUTES", 60)
    return {
        "key": f"{event.id}:{to}", "messageId": event.id, "parentKey": parent, "depth": depth,
        "from": sender, "to": to, "request": _excerpt(request),
        "expected": _excerpt(handoff.get("expected_output")),
        "status": "open", "blockedReason": None, "createdAt": event.timestamp,
        "finishedAt": None, "replyId": None,
        "deadlineAt": event.timestamp + int(minutes * 60_000) if minutes else None,
    }


def derive(db, workspace_id: str, channel_name: str, now_ms: int | None = None) -> list:
    """Delegations in a thread, oldest first. Status is open, overdue, done,
    failed, cancelled or blocked (the guard did not wake the target)."""
    now_ms = now_ms or int(time.time() * 1000)
    events = messages(db, workspace_id, channel_name)
    out: list = []
    requests: dict = {}  # agent -> the newest request a person made of it

    def finish(entry, event, failed):
        entry.update(status="failed" if failed else "done", finishedAt=event.timestamp, replyId=event.id)

    for event in events:
        meta = event.metadata_ or {}
        content = str((event.payload or {}).get("content") or "")
        source = event.source or ""
        if source.startswith("human:"):
            sender = source[len("human:"):]
            for to in woken(meta):
                requests[to] = _entry(event, sender, to, content, None, 0)
                requests[to].update(fromPerson=True, deadlineAt=None)
            continue
        if not source.startswith("openagents:"):
            continue
        sender = source[len("openagents:"):]
        reply_to = meta.get("in_reply_to")
        status_kind = meta.get("status_kind")

        returned_to, closed = set(), []
        for entry in [*out, *requests.values()]:
            if entry["to"] != sender or entry["status"] != "open":
                continue
            answers = reply_to == entry["messageId"] if reply_to else status_kind in ("completed", "error")
            if answers:
                finish(entry, event, status_kind == "error")
                returned_to.add(entry["from"])
                closed.append(entry)

        handoff = meta.get("handoff") if isinstance(meta.get("handoff"), dict) else None
        if status_kind == "error":
            continue
        if handoff and handoff.get("to"):
            targets = [handoff["to"]]
        else:
            targets = [t for t in woken(meta) if t not in returned_to]
        parent = next((e for e in reversed(out) if e["to"] == sender and (e["status"] == "open" or e in closed)), None)
        if parent is None and targets:
            parent = requests.get(sender)
            if parent is not None and parent not in out:
                out.append(parent)
        for to in targets:
            if to == sender:
                continue
            request = handoff.get("request") if handoff else content
            entry = _entry(event, sender, to, request, parent["key"] if parent else None,
                           parent["depth"] + 1 if parent else 0, handoff)
            if meta.get("loop_guard") and to not in woken(meta):
                entry.update(status="blocked", blockedReason=meta["loop_guard"], deadlineAt=None)
            out.append(entry)

    if out:
        stops = _stops(db, workspace_id, channel_name, out[0]["createdAt"])
        for entry in out:
            if entry["status"] != "open":
                continue
            if any(ts >= entry["createdAt"] for ts in stops):
                entry["status"] = "cancelled"
            elif entry["deadlineAt"] and now_ms > entry["deadlineAt"]:
                entry["status"] = "overdue"
    return out
