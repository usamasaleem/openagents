# -*- coding: utf-8 -*-
"""
Where an agent's work runs: the execution target.

Today there is one real target, `personal`: the computer of the person who owns the agent,
reached through that person's paired connector (a `Node`). `cloud` is declared so the
routing has a place for it, but it is not provisioned and always answers "not available";
nothing here ever falls back to another computer or to this server.

`resolve()` is pure (rows in, answer out) so the rules are easy to test. The router turns
the answer into what each viewer may see.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional

PERSONAL = "personal"
CLOUD = "cloud"

# States, from "can run now" to "cannot".
READY = "ready"
BUSY = "busy"
AGENT_OFFLINE = "agent_offline"      # the computer is on but this agent's connector is not running
DEVICE_OFFLINE = "device_offline"    # the computer is off, asleep or disconnected
NO_DEVICE = "no_device"              # the agent is not bound to any computer
MISMATCH = "mismatch"                # the agent and its computer have different owners: refuse
NOT_AVAILABLE = "not_available"      # target kind exists but is not set up (cloud)

RUNNABLE = {READY, BUSY}

MESSAGES = {
    READY: "Ready on your computer.",
    BUSY: "Working on another request. New requests queue behind it.",
    AGENT_OFFLINE: "The agent is not running on the computer. Start the connector there.",
    DEVICE_OFFLINE: "The computer is offline. Work waits until it is back; it never runs anywhere else.",
    NO_DEVICE: "This agent is not paired to a computer.",
    MISMATCH: "This agent and its computer belong to different people, so it will not run.",
    NOT_AVAILABLE: "Cloud execution is not set up.",
}


@dataclass(frozen=True)
class Target:
    kind: str
    state: str
    node_id: Optional[str] = None
    node_name: Optional[str] = None
    os: Optional[str] = None
    message: str = ""
    can_run: bool = False
    extra: dict = field(default_factory=dict)


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def node_online(node, now: datetime, timeout: timedelta) -> bool:
    hb = _aware(getattr(node, "last_heartbeat", None))
    return bool(node and hb is not None and (now - hb) <= timeout and (node.status or "") != "offline_forced")


def kind_of(member) -> str:
    """Every agent runs on a personal computer today. A hosted (cloud) agent has no node."""
    return PERSONAL


def _personal(member, node, now: datetime, timeout: timedelta) -> Target:
    if node is None or not member.node_id:
        return Target(PERSONAL, NO_DEVICE, message=MESSAGES[NO_DEVICE])
    owner = (member.owner_email or "").strip().lower()
    node_owner = (node.owner_email or "").strip().lower()
    if owner and node_owner and owner != node_owner:
        return Target(PERSONAL, MISMATCH, node_id=str(node.id), message=MESSAGES[MISMATCH])
    base = dict(node_id=str(node.id), node_name=node.name or node.hostname, os=node.os)
    if not node_online(node, now, timeout):
        return Target(PERSONAL, DEVICE_OFFLINE, message=MESSAGES[DEVICE_OFFLINE], **base)
    if (member.status or "") != "online":
        return Target(PERSONAL, AGENT_OFFLINE, message=MESSAGES[AGENT_OFFLINE], **base)
    busy = (member.presence_state == "working") or (member.queue_depth or 0) > 0 or bool(member.busy_channels)
    state = BUSY if busy else READY
    return Target(PERSONAL, state, message=MESSAGES[state], can_run=True, **base)


def _cloud(member, node, now: datetime, timeout: timedelta) -> Target:
    # Reserved. Future cloud execution must run in an isolated environment, never on the
    # production server, and must be provisioned and approved first.
    return Target(CLOUD, NOT_AVAILABLE, message=MESSAGES[NOT_AVAILABLE])


RESOLVERS: dict[str, Callable[..., Target]] = {PERSONAL: _personal, CLOUD: _cloud}


def resolve(member, node, now: Optional[datetime] = None, timeout: timedelta = timedelta(seconds=90)) -> Target:
    now = now or datetime.now(timezone.utc)
    return RESOLVERS[kind_of(member)](member, node, now, timeout)


# What a person's own computer can do for one provider, from the device's own runtime report.
PROVIDERS = (("claude", "Claude Code"), ("codex", "Codex"))


def runtime_state(runtimes: list, agent_type: str) -> tuple[str, str]:
    """('ready'|'not_signed_in'|'not_installed'|'unknown', message) for one provider on a device."""
    for r in runtimes or []:
        if (r or {}).get("type") != agent_type:
            continue
        if not r.get("installed"):
            return "not_installed", r.get("message") or "Not installed on this computer."
        if r.get("ready"):
            return "ready", r.get("message") or "Installed and signed in."
        return "not_signed_in", r.get("message") or "Installed but not signed in."
    return "unknown", "This computer has not reported this tool yet."
