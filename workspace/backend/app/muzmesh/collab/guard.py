"""Stops agents in a thread from waking each other without end.

The message is always stored and shown; past a limit it just wakes nobody. A
message from a person (or a routine or timer firing) starts a new allowance.
Limits come from the environment; 0 turns one off.
"""
from sqlalchemy import func, select

from app.models import Channel, EventRecord
from .delegations import MESSAGE, NOBODY, derive, is_chat, number, woken

NOTICES = {
    "agent_chain": "Agents have woken each other {limit} times with no message from a person, so they are paused. Send a message to continue.",
    "delegation_limit": "{limit} delegated tasks are already open in this thread, so this one was not started. Wait for one to finish or press Stop.",
}


def chain_limit() -> int:
    return number("MUZMESH_AGENT_CHAIN_LIMIT", 8)


def fanout_limit() -> int:
    return number("MUZMESH_AGENT_FANOUT_LIMIT", 3)


def open_limit() -> int:
    return number("MUZMESH_OPEN_DELEGATION_LIMIT", 6)


def last_input(db, workspace_id: str, target: str) -> int:
    """When something other than an agent or a workspace notice last spoke."""
    return db.scalar(select(func.max(EventRecord.timestamp)).where(
        EventRecord.network_id == workspace_id, EventRecord.target == target,
        EventRecord.type == MESSAGE, EventRecord.source.not_like("openagents:%"),
        EventRecord.source != "system:workspace",
    )) or 0


def _since(db, workspace_id: str, target: str, since: int) -> list:
    return db.execute(select(EventRecord.source, EventRecord.payload, EventRecord.metadata_).where(
        EventRecord.network_id == workspace_id, EventRecord.target == target,
        EventRecord.type == MESSAGE, EventRecord.timestamp >= since,
    ).order_by(EventRecord.timestamp.desc()).limit(300)).all()


def _duplicate_or_full(db, workspace_id, channel_name, event) -> str | None:
    handoff = (event.metadata or {}).get("handoff")
    if not isinstance(handoff, dict):
        return None
    sender = event.source.removeprefix("openagents:")
    live = [d for d in derive(db, workspace_id, channel_name)
            if d["status"] == "open" and not d.get("fromPerson")]
    request = " ".join(str(handoff.get("request") or "").split())[:200]
    for entry in live:
        if entry["from"] == sender and entry["to"] == handoff.get("to") and (entry["request"] or "").rstrip("…") == request:
            return "duplicate_delegation"
    reply_to = (event.metadata or {}).get("in_reply_to")
    closing = {d["key"] for d in live if d["to"] == sender and d["messageId"] == reply_to}
    limit = open_limit()
    if limit and len([d for d in live if d["key"] not in closing]) >= limit:
        return "delegation_limit"
    return None


def bound(db, workspace, channel, event, targets, notify) -> list:
    """The agents an agent's message may wake. `notify` posts the thread notice."""
    wanted = [t for t in targets if t != NOBODY]
    if not wanted or not is_chat(event.payload):
        return targets
    wid, target = str(workspace.id), f"channel/{channel.name}"
    # One decision at a time per thread, so two replies can't both take the last slot.
    db.execute(select(Channel.id).where(Channel.id == channel.id).with_for_update())
    since = last_input(db, wid, target)
    rows = _since(db, wid, target, since)
    limit, reason = chain_limit(), None
    woke = sum(1 for source, payload, meta in rows
               if (source or "").startswith("openagents:") and is_chat(payload) and woken(meta))
    if limit and woke >= limit:
        reason = "agent_chain"
    else:
        reason = _duplicate_or_full(db, wid, channel.name, event)
        limit = open_limit()
    if reason:
        event.metadata["loop_guard"] = reason
        noticed = any(source == "system:workspace" and (meta or {}).get("system_notice") == reason
                      for source, _, meta in rows)
        if reason in NOTICES and not noticed:
            notify(db, workspace, channel.name, NOTICES[reason].format(limit=limit), notice=reason)
        return []
    most = fanout_limit()
    if most and len(wanted) > most:
        event.metadata["fanout_dropped"] = wanted[most:]
        return wanted[:most]
    return wanted
