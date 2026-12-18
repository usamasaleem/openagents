# -*- coding: utf-8 -*-
"""Usage dashboard aggregation and inline widget summaries.

Activity totals are explicitly local/provider-stream records, never quota
truth. Provider-reported state lives on the account cards and is kept
separate. Everything is filtered by account visibility server-side; raw
activity from a private personal account never leaks through aggregates.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Node,
    Workspace,
)
from app.muzmesh.usage.models import (
    UsageAccount,
    UsageActivityEvent,
    UsageProviderSnapshot,
    UsageSnapshotPoint,
    UsageSyncState,
)
from app.muzmesh.usage.alerts import visible_recent_alerts
from app.muzmesh.usage.contracts import clean_label, iso
from app.muzmesh.usage.service import (
    aware,
    can_view_account,
    norm_email,
    now_utc,
    serialize_account,
    serialize_accounts_for_workspace,
    serialize_event,
    viewer_context,
    visible_accounts,
)

RANGES = {"24h": timedelta(hours=24), "7d": timedelta(days=7), "30d": timedelta(days=30), "90d": timedelta(days=90), "all": None}


def parse_range(range_key: Optional[str], days: Optional[int] = None) -> tuple[str, Optional[datetime]]:
    now = now_utc()
    if days is not None and days > 0:
        days = min(int(days), 3650)
        return f"{days}d", now - timedelta(days=days)
    key = (range_key or "30d").strip().lower()
    if key not in RANGES:
        key = "30d"
    delta = RANGES[key]
    return key, (now - delta) if delta is not None else None


def _device_owner_map(db: Session, workspace_id: str) -> dict[str, Optional[str]]:
    rows = db.execute(select(Node.id, Node.owner_email).where(Node.workspace_id == str(workspace_id))).all()
    return {str(nid): norm_email(owner) for nid, owner in rows}


def load_visible_events(
    db: Session,
    workspace: Workspace,
    ctx: dict,
    *,
    since: Optional[datetime] = None,
    provider: Optional[str] = None,
    account_id: Optional[str] = None,
    agent: Optional[str] = None,
    project: Optional[str] = None,
    source: Optional[str] = None,
) -> list[UsageActivityEvent]:
    stmt = select(UsageActivityEvent).where(UsageActivityEvent.workspace_id == str(workspace.id))
    if since is not None:
        stmt = stmt.where(UsageActivityEvent.occurred_at >= since)
    if provider:
        stmt = stmt.where(UsageActivityEvent.provider == provider)
    if account_id:
        stmt = stmt.where(UsageActivityEvent.account_id == account_id)
    if agent:
        stmt = stmt.where(UsageActivityEvent.agent_name == agent)
    if project:
        stmt = stmt.where(
            (UsageActivityEvent.project_key == project) | (UsageActivityEvent.project_label == project)
        )
    if source:
        stmt = stmt.where(UsageActivityEvent.source == source)
    rows = db.execute(stmt.order_by(UsageActivityEvent.occurred_at.asc())).scalars().all()

    accounts = db.execute(select(UsageAccount).where(UsageAccount.workspace_id == str(workspace.id))).scalars().all()
    accounts_by_id = {a.id: a for a in accounts}
    node_owners = _device_owner_map(db, str(workspace.id))
    email = ctx.get("email")
    is_admin = bool(ctx.get("is_admin"))
    out: list[UsageActivityEvent] = []
    for ev in rows:
        if ev.account_id:
            acct = accounts_by_id.get(ev.account_id)
            if acct is not None and not can_view_account(acct, ctx):
                continue
            if acct is not None:
                owner = norm_email(acct.owner_email)
                if (acct.visibility or "private") == "private" and owner and owner != email:
                    continue
            out.append(ev)
            continue
        owner = node_owners.get(ev.device_id)
        if owner:
            # Raw local-device activity is personal: only its device owner sees it.
            if email and owner == email:
                out.append(ev)
            continue
        # Unowned/workspace-level records (e.g. openagents runs) are shared.
        if ev.source == "openagents_run" or ctx.get("machine") or is_admin or email:
            out.append(ev)
    return out


def _sum(values) -> int:
    return int(sum(v for v in values if v is not None))


def _cost_buckets(events: list[UsageActivityEvent]) -> dict:
    total = 0.0
    estimated = 0.0
    reported = 0.0
    included = 0.0
    uncategorized = 0.0
    for ev in events:
        if ev.cost_amount_usd is None:
            continue
        amount = float(ev.cost_amount_usd)
        total += amount
        if ev.cost_kind == "provider_reported":
            reported += amount
        elif ev.cost_kind == "included":
            included += amount
        elif ev.cost_kind == "estimated":
            estimated += amount
        else:
            uncategorized += amount
    return {
        "costUsd": round(total, 6),
        "estimatedCostUsd": round(estimated, 6),
        "providerReportedCostUsd": round(reported, 6),
        "includedCostUsd": round(included, 6),
        "uncategorizedCostUsd": round(uncategorized, 6),
    }


def _event_rollup(events: list[UsageActivityEvent]) -> dict:
    roll = {
        "events": len(events),
        "inputTokens": _sum(e.input_tokens for e in events),
        "outputTokens": _sum(e.output_tokens for e in events),
        "cachedReadTokens": _sum(e.cached_read_tokens for e in events),
        "cacheWriteTokens": _sum(e.cache_write_tokens for e in events),
        "reasoningTokens": _sum(e.reasoning_tokens for e in events),
        "durationMs": _sum(e.duration_ms for e in events),
        "sessions": len({e.session_id for e in events if e.session_id}),
    }
    roll["totalTokens"] = roll["inputTokens"] + roll["outputTokens"] + roll["cachedReadTokens"] + roll["cacheWriteTokens"]
    roll.update(_cost_buckets(events))
    return roll


def _bucket_key(dt: datetime, granularity: str) -> tuple[str, datetime]:
    dt = aware(dt) or now_utc()
    if granularity == "month":
        start = dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return start.strftime("%Y-%m"), start
    if granularity == "week":
        start = (dt - timedelta(days=dt.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        return start.strftime("%Y-%m-%d"), start
    start = dt.replace(hour=0, minute=0, second=0, microsecond=0)
    return start.strftime("%Y-%m-%d"), start


def _bucket_step(start: datetime, granularity: str) -> datetime:
    if granularity == "month":
        if start.month == 12:
            return start.replace(year=start.year + 1, month=1)
        return start.replace(month=start.month + 1)
    if granularity == "week":
        return start + timedelta(days=7)
    return start + timedelta(days=1)


def choose_granularity(range_key: str, since: Optional[datetime], granularity: Optional[str]) -> str:
    g = (granularity or "").strip().lower()
    if g in ("day", "week", "month"):
        return g
    if range_key in ("24h", "7d", "30d", "90d"):
        if range_key == "90d":
            return "week"
        return "day"
    return "month"


def build_history(events: list[UsageActivityEvent], since: Optional[datetime], until: datetime, granularity: str) -> list[dict]:
    if since is None:
        if events:
            since = min(aware(e.occurred_at) for e in events if e.occurred_at)
        else:
            since = until - timedelta(days=30)
    since = aware(since) or until
    buckets: dict[str, dict] = {}
    cursor_key, cursor = _bucket_key(since, granularity)
    guard = 0
    while cursor <= until and guard < 1300:
        buckets[cursor_key] = {
            "bucket": cursor_key,
            "start": iso(cursor),
            "end": iso(_bucket_step(cursor, granularity)),
            **_event_rollup([]),
        }
        cursor = _bucket_step(cursor, granularity)
        cursor_key, _ = _bucket_key(cursor, granularity)
        guard += 1
    grouped: dict[str, list[UsageActivityEvent]] = {}
    for ev in events:
        key, _ = _bucket_key(ev.occurred_at, granularity)
        grouped.setdefault(key, []).append(ev)
        if key not in buckets:
            # Event just outside the zero-filled range (e.g. timezone edge).
            _, start = _bucket_key(ev.occurred_at, granularity)
            buckets[key] = {
                "bucket": key,
                "start": iso(start),
                "end": iso(_bucket_step(start, granularity)),
                **_event_rollup([]),
            }
    for key, evs in grouped.items():
        roll = _event_rollup(evs)
        buckets[key].update(roll)
    return [buckets[k] for k in sorted(buckets.keys())]


def _group_rollup(events: list[UsageActivityEvent], key_fn) -> dict[str, list[UsageActivityEvent]]:
    out: dict[str, list[UsageActivityEvent]] = {}
    for ev in events:
        k = key_fn(ev)
        if k is None:
            continue
        out.setdefault(k, []).append(ev)
    return out


def _latest_event_for_account(db: Session, account_id: str) -> Optional[UsageActivityEvent]:
    return db.execute(
        select(UsageActivityEvent)
        .where(UsageActivityEvent.account_id == account_id)
        .order_by(UsageActivityEvent.occurred_at.desc())
        .limit(1)
    ).scalar_one_or_none()


def build_overview(
    db: Session,
    workspace: Workspace,
    ctx: dict,
    *,
    range_key: str = "30d",
    days: Optional[int] = None,
    provider: Optional[str] = None,
    account_id: Optional[str] = None,
    agent: Optional[str] = None,
    project: Optional[str] = None,
    source: Optional[str] = None,
    granularity: Optional[str] = None,
) -> dict:
    now = now_utc()
    range_key, since = parse_range(range_key, days)
    gran = choose_granularity(range_key, since, granularity)
    provider = clean_label(provider, 40) if provider else None
    agent_filter = clean_label(agent, 120) if agent else None
    project_filter = clean_label(project, 160) if project else None
    source_filter = clean_label(source, 30) if source else None

    account_cards = serialize_accounts_for_workspace(
        db, workspace, ctx, provider=provider,
        account_ids=[account_id] if account_id else None,
    )
    visible_ids = {a["id"] for a in account_cards}
    events = load_visible_events(
        db, workspace, ctx,
        since=since, provider=provider, account_id=account_id,
        agent=agent_filter, project=project_filter, source=source_filter,
    )
    # Events tied to accounts filtered out by provider/account selection are
    # already handled by SQL filters; unlinked events only apply when no
    # account filter is set.
    if account_id and not visible_ids:
        events = []

    totals = _event_rollup(events)
    by_provider = []
    for key, evs in sorted(_group_rollup(events, lambda e: e.provider).items()):
        roll = _event_rollup(evs)
        matching = [a for a in account_cards if a["provider"] == key]
        by_provider.append({
            "provider": key,
            **roll,
            "accountCount": len(matching),
            "accountsAttention": sum(1 for a in matching if a["health"]["status"] not in ("connected",)),
            "lastActiveAt": iso(max((aware(e.occurred_at) for e in evs), default=None)),
        })

    by_agent = []
    for key, evs in sorted(_group_rollup(events, lambda e: e.agent_name or ("(unattributed)")).items()):
        roll = _event_rollup(evs)
        models = sorted({e.model_id for e in evs if e.model_id})
        by_agent.append({
            "agentName": key,
            **roll,
            "models": models,
            "lastActiveAt": iso(max((aware(e.occurred_at) for e in evs), default=None)),
        })
    by_agent.sort(key=lambda r: (r["totalTokens"] + r["costUsd"] * 1_000_000, r["events"]), reverse=True)

    by_project = []
    for key, evs in sorted(_group_rollup(events, lambda e: e.project_key or e.project_label or "").items()):
        if not key:
            continue
        roll = _event_rollup(evs)
        label = next((e.project_label for e in evs if e.project_label), key)
        by_project.append({
            "projectKey": key,
            "projectLabel": label,
            **roll,
            "lastActiveAt": iso(max((aware(e.occurred_at) for e in evs), default=None)),
        })
    by_project.sort(key=lambda r: (r["totalTokens"] + r["costUsd"] * 1_000_000, r["events"]), reverse=True)

    by_model = []
    for key, evs in sorted(_group_rollup(events, lambda e: e.model_id or "").items()):
        if not key:
            continue
        roll = _event_rollup(evs)
        providers = sorted({e.provider for e in evs})
        by_model.append({
            "modelId": key,
            "providers": providers,
            "reported": any(bool(e.model_reported) for e in evs),
            **roll,
            "lastActiveAt": iso(max((aware(e.occurred_at) for e in evs), default=None)),
        })
    by_model.sort(key=lambda r: (r["totalTokens"] + r["costUsd"] * 1_000_000, r["events"]), reverse=True)
    total_tokens_all = totals["totalTokens"] or 1
    for row in by_model:
        row["share"] = round(row["totalTokens"] / total_tokens_all, 4) if totals["totalTokens"] else None

    by_source = []
    for key, evs in sorted(_group_rollup(events, lambda e: e.source).items()):
        by_source.append({"source": key, **_event_rollup(evs)})

    history = build_history(events, since, now, gran)

    provider_health = [
        {
            "accountId": a["id"],
            "provider": a["provider"],
            "label": a["label"],
            "ownerEmail": a["ownerEmail"],
            "visibility": a["visibility"],
            "status": a["health"]["status"],
            "reportedStatus": a["health"]["reportedStatus"],
            "errorCode": a["health"]["errorCode"],
            "stale": a["health"]["stale"],
            "observedAt": a["observedAt"],
            "lastSuccessAt": a["health"]["lastSuccessAt"],
            "retryAfterSeconds": a["health"]["retryAfterSeconds"],
        }
        for a in account_cards
    ]
    attention = [h for h in provider_health if h["status"] != "connected"]

    recent_alerts = visible_recent_alerts(db, str(workspace.id), list(visible_ids))

    return {
        "generatedAt": iso(now),
        "range": range_key,
        "granularity": gran,
        "since": iso(since),
        "until": iso(now),
        "filters": {
            "provider": provider,
            "accountId": account_id,
            "agent": agent_filter,
            "project": project_filter,
            "source": source_filter,
        },
        "viewer": {
            "email": ctx.get("email"),
            "role": ctx.get("role"),
            "isAdmin": bool(ctx.get("is_admin")),
            "machine": bool(ctx.get("machine")),
        },
        "accounts": account_cards,
        "summary": {
            "totals": totals,
            "byProvider": by_provider,
            "byAgent": by_agent,
            "byProject": by_project,
            "byModel": by_model,
            "modelDistribution": by_model,
            "bySource": by_source,
            "history": history,
            "daily": history if gran == "day" else build_history(events, since, now, "day"),
        },
        "providerHealth": provider_health,
        "attention": attention,
        "recentAlerts": recent_alerts,
        "planes": {
            "providerReported": {
                "label": "Provider-reported",
                "description": "Quota windows, credits, plan and health reported by each provider or CLI.",
                "accountCount": len(account_cards),
                "observedAccounts": sum(1 for a in account_cards if a["observedAt"]),
            },
            "locallyRecorded": {
                "label": "Recorded activity",
                "description": "Additive tokens, cost estimates and context recorded by OpenAgents devices and runs.",
                "events": totals["events"],
                "inputTokens": totals["inputTokens"],
                "outputTokens": totals["outputTokens"],
                "costUsd": totals["costUsd"],
                "window": f"{range_key}",
            },
        },
    }


def build_widget(db: Session, workspace: Workspace, ctx: dict, *, agent: Optional[str] = None) -> dict:
    """Compact payload for the composer, sidebar, agent settings and directory."""
    now = now_utc()
    account_cards = serialize_accounts_for_workspace(db, workspace, ctx)
    agent_filter = clean_label(agent, 120) if agent else None

    # 24h activity summary (agent-scoped when requested).
    events_24h = load_visible_events(
        db, workspace, ctx, since=now - timedelta(hours=24), agent=agent_filter
    )
    roll_24h = _event_rollup(events_24h)
    events_7d = load_visible_events(
        db, workspace, ctx, since=now - timedelta(days=7), agent=agent_filter
    )
    roll_7d = _event_rollup(events_7d)

    # Accounts linked to this agent through recorded activity (or matching an
    # agent's name in a snapshot live session).
    linked_ids: set[str] = set()
    if agent_filter:
        recent_events = load_visible_events(
            db, workspace, ctx, since=now - timedelta(days=30), agent=agent_filter
        )
        linked_ids = {e.account_id for e in recent_events if e.account_id}
        for a in account_cards:
            la = a.get("latestActivity") or {}
            if la.get("agentName") == agent_filter and a["id"] not in linked_ids:
                linked_ids.add(a["id"])

    compact_accounts = []
    for a in account_cards:
        # Scoped to an agent: only accounts that agent has actually used. Never fall back to other
        # people's or other providers' accounts (a Claude thread must not show Codex limits).
        if agent_filter and a["id"] not in linked_ids:
            continue
        compact_accounts.append({
            "id": a["id"],
            "provider": a["provider"],
            "label": a["label"],
            "authKind": a["authKind"],
            "ownerEmail": a["ownerEmail"],
            "accountEmail": a.get("accountEmail"),
            "isOwn": a["isOwn"],
            "visibility": a["visibility"],
            "canManage": a["canManage"],
            "planType": a["planType"],
            "windows": a["windows"],
            "credits": a["credits"],
            "health": a["health"],
            "observedAt": a["observedAt"],
            "latestActivity": a["latestActivity"],
            "unavailable": a["unavailable"],
        })
    compact_accounts.sort(key=lambda a: (
        0 if a["health"]["status"] != "connected" else 1,
        -max([w["usedPercent"] for w in a["windows"] if w.get("usedPercent") is not None] or [-1]),
    ))

    latest_event = None
    if agent_filter:
        # Latest recorded event for this agent (visible only).
        agent_events = [e for e in load_visible_events(db, workspace, ctx, agent=agent_filter, since=now - timedelta(days=90))]
        if agent_events:
            latest_event = agent_events[-1]
    activity_view = None
    if latest_event is not None:
        activity_view = {
            "modelId": latest_event.model_id,
            "modelReported": bool(latest_event.model_reported),
            "reasoningEffortConfigured": latest_event.reasoning_effort_configured,
            "reasoningEffortEffective": latest_event.reasoning_effort_effective,
            "effortSource": latest_event.effort_source,
            "contextWindowSize": latest_event.context_window_size,
            "contextUsedTokens": latest_event.context_used_tokens,
            "contextUsedPercent": float(latest_event.context_used_percent) if latest_event.context_used_percent is not None else None,
            "sessionId": latest_event.session_id,
            "provider": latest_event.provider,
            "accountId": latest_event.account_id,
            "observedAt": iso(aware(latest_event.occurred_at)),
            "origin": latest_event.source,
        }
    elif agent_filter and compact_accounts:
        for a in compact_accounts:
            la = a.get("latestActivity") or {}
            if la.get("modelId") or la.get("modelReported") is not None:
                activity_view = {
                    "modelId": la.get("modelId"),
                    "modelReported": la.get("modelReported"),
                    "reasoningEffortConfigured": la.get("reasoningEffortConfigured"),
                    "reasoningEffortEffective": la.get("reasoningEffortEffective"),
                    "effortSource": la.get("effortSource"),
                    "contextWindowSize": la.get("contextWindowSize"),
                    "contextUsedTokens": la.get("contextUsedTokens"),
                    "contextUsedPercent": la.get("contextUsedPercent"),
                    "sessionId": la.get("sessionId"),
                    "provider": a["provider"],
                    "accountId": a["id"],
                    "observedAt": la.get("observedAt"),
                    "origin": la.get("origin"),
                }
                break

    attention_count = sum(1 for a in account_cards if a["health"]["status"] != "connected")
    return {
        "generatedAt": iso(now),
        "agent": agent_filter,
        "accountCount": len(account_cards),
        "visibleAccountCount": len(account_cards),
        "accountsShown": len(compact_accounts),
        "attentionCount": attention_count,
        "accounts": compact_accounts,
        "activity": activity_view,
        "summary24h": roll_24h,
        "summary7d": roll_7d,
        "recentAlerts": visible_recent_alerts(db, str(workspace.id), [a["id"] for a in compact_accounts], limit=5),
    }


HEADROOM_WINDOWS = ("five_hour", "seven_day")


def account_headroom(card: dict) -> dict:
    """Remaining subscription room for one account card, from provider-reported windows only.

    headroom = 100 - the most-used of the 5-hour and weekly windows. Anything we cannot read
    (disconnected, no windows reported) is ``basis: "unknown"`` with ``headroom: None``; it is
    never guessed.
    """
    windows = {w.get("key"): w for w in card.get("windows") or [] if w.get("key") in HEADROOM_WINDOWS}
    used = {}
    for key in HEADROOM_WINDOWS:
        value = (windows.get(key) or {}).get("usedPercent")
        if value is None:
            continue
        try:
            used[key] = max(0.0, min(100.0, float(value)))
        except (TypeError, ValueError):
            continue
    connected = (card.get("health") or {}).get("status") == "connected"
    known = connected and bool(used)
    tightest = max(used, key=used.get) if used else None
    return {
        "accountId": card["id"],
        "provider": card["provider"],
        "label": card.get("label"),
        "accountEmail": card.get("accountEmail"),
        "isOwn": card.get("isOwn"),
        "health": (card.get("health") or {}).get("status"),
        "fiveHourUsedPercent": used.get("five_hour"),
        "weeklyUsedPercent": used.get("seven_day"),
        "headroom": round(100.0 - used[tightest], 1) if known else None,
        "basis": "provider" if known else "unknown",
        "limitedBy": tightest if known else None,
        "resetsAt": (windows.get(tightest) or {}).get("resetsAt") if known else None,
        "observedAt": card.get("observedAt"),
    }


def build_headroom(db: Session, workspace: Workspace, ctx: dict) -> dict:
    """Which subscription each agent runs on and how much room it has left.

    The link is the same as the agent widget: the account the agent most recently recorded
    activity against (last 30 days), else an account whose live session names the agent. Only
    accounts the viewer may see are used, so a private account never leaks through an agent.
    """
    now = now_utc()
    cards = {a["id"]: a for a in serialize_accounts_for_workspace(db, workspace, ctx)}
    latest: dict[str, str] = {}
    for ev in load_visible_events(db, workspace, ctx, since=now - timedelta(days=30)):
        if ev.agent_name and ev.account_id in cards:
            latest[ev.agent_name] = ev.account_id  # events are oldest first; newest wins
    for card in cards.values():
        name = (card.get("latestActivity") or {}).get("agentName")
        if name and name not in latest:
            latest[name] = card["id"]
    return {
        "generatedAt": iso(now),
        "agents": {name: account_headroom(cards[acct]) for name, acct in sorted(latest.items())},
    }


def build_account_detail(
    db: Session,
    workspace: Workspace,
    ctx: dict,
    account: UsageAccount,
    *,
    range_key: str = "30d",
    days: Optional[int] = None,
    granularity: Optional[str] = None,
) -> dict:
    from app.muzmesh.usage.contracts import default_capabilities
    from app.muzmesh.usage.service import latest_activity_for_account, serialize_sync_state

    now = now_utc()
    range_key, since = parse_range(range_key, days)
    gran = choose_granularity(range_key, since, granularity)
    snapshot = db.execute(
        select(UsageProviderSnapshot).where(UsageProviderSnapshot.account_id == account.id)
    ).scalar_one_or_none()
    syncs = db.execute(
        select(UsageSyncState).where(UsageSyncState.account_id == account.id).order_by(UsageSyncState.updated_at.desc())
    ).scalars().all()
    latest_event = _latest_event_for_account(db, account.id)
    card = serialize_account(
        account, snapshot=snapshot, syncs=list(syncs), latest_event=latest_event,
        ctx=ctx, now=now,
    )
    events = load_visible_events(db, workspace, ctx, since=since, account_id=account.id)
    history = build_history(events, since, now, gran)
    by_model = []
    for key, evs in sorted(_group_rollup(events, lambda e: e.model_id or "").items()):
        if not key:
            continue
        by_model.append({"modelId": key, **_event_rollup(evs)})
    by_model.sort(key=lambda r: (r["totalTokens"] + r["costUsd"] * 1_000_000), reverse=True)
    recent = sorted(events, key=lambda e: aware(e.occurred_at) or now, reverse=True)[:50]
    points = db.execute(
        select(UsageSnapshotPoint)
        .where(UsageSnapshotPoint.account_id == account.id)
        .order_by(UsageSnapshotPoint.received_at.desc())
        .limit(120)
    ).scalars().all()
    history_points = [
        {
            "observedAt": iso(aware(p.observed_at)),
            "receivedAt": iso(aware(p.received_at)),
            "windows": [
                {
                    "key": w.get("key"),
                    "usedPercent": w.get("usedPercent"),
                    "resetsAt": iso(datetime.fromtimestamp(w["resetsAt"], tz=timezone.utc)) if isinstance(w.get("resetsAt"), (int, float)) and w.get("resetsAt") < 10_000_000_000 else None,
                    "usedUsd": w.get("usedUsd"),
                    "limitUsd": w.get("limitUsd"),
                }
                for w in ((p.payload or {}).get("windows") or [])
                if isinstance(w, dict)
            ][:8],
            "credits": (p.payload or {}).get("credits"),
            "health": (p.payload or {}).get("health"),
        }
        for p in reversed(points)
    ]
    return {
        "generatedAt": iso(now),
        "range": range_key,
        "granularity": gran,
        "account": card,
        "totals": _event_rollup(events),
        "history": history,
        "byModel": by_model,
        "recentEvents": [serialize_event(e, include_ids=True) for e in recent],
        "snapshotHistory": history_points,
        "sync": [serialize_sync_state(s) for s in syncs],
        "syncSources": sorted({s.collector for s in syncs}),
        "alerts": visible_recent_alerts(db, str(workspace.id), [account.id], limit=20),
    }


def build_admin_monitoring(db: Session, workspace: Workspace) -> dict:
    """Shared/workspace account monitoring for admins.

    Never includes anyone's private personal accounts. Private-by-default
    means admins only see accounts their owners chose to share (or shared
    workspace keys).
    """
    now = now_utc()
    rows = db.execute(
        select(UsageAccount).where(UsageAccount.workspace_id == str(workspace.id))
    ).scalars().all()
    shared = [
        a for a in rows
        if a.scope == "workspace" or (a.visibility or "private") in ("workspace", "admins")
    ]
    shared_ids = [a.id for a in shared]
    snapshots = {
        s.account_id: s for s in db.execute(
            select(UsageProviderSnapshot).where(UsageProviderSnapshot.account_id.in_(shared_ids))
        ).scalars().all()
    } if shared_ids else {}
    sync_rows = db.execute(
        select(UsageSyncState).where(UsageSyncState.account_id.in_(shared_ids))
    ).scalars().all() if shared_ids else []
    sync_by_account: dict[str, list[UsageSyncState]] = {}
    for s in sync_rows:
        sync_by_account.setdefault(s.account_id, []).append(s)
    latest_by_account: dict[str, UsageActivityEvent] = {}
    if shared_ids:
        for ev in db.execute(
            select(UsageActivityEvent)
            .where(UsageActivityEvent.account_id.in_(shared_ids))
            .order_by(UsageActivityEvent.occurred_at.asc())
        ).scalars().all():
            latest_by_account[ev.account_id] = ev
    admin_ctx = {"email": norm_email(workspace.creator_email), "role": "owner", "is_admin": True, "machine": True}
    cards = [
        serialize_account(
            a, snapshot=snapshots.get(a.id), syncs=sync_by_account.get(a.id, []),
            latest_event=latest_by_account.get(a.id), ctx=admin_ctx, now=now,
        )
        for a in shared
    ]
    by_owner: dict[str, dict] = {}
    for card in cards:
        owner = card.get("ownerEmail") or "(workspace)"
        entry = by_owner.setdefault(owner, {"ownerEmail": owner, "accounts": 0, "providers": [], "attention": 0})
        entry["accounts"] += 1
        if card["provider"] not in entry["providers"]:
            entry["providers"].append(card["provider"])
        if card["health"]["status"] != "connected":
            entry["attention"] += 1
    return {
        "generatedAt": iso(now),
        "accounts": cards,
        "byOwner": sorted(by_owner.values(), key=lambda r: (-r["accounts"], r["ownerEmail"])),
        "sharedAccountCount": len(cards),
        "attentionCount": sum(1 for c in cards if c["health"]["status"] != "connected"),
        "note": "Only workspace-shared accounts and workspace keys are shown. Personal private accounts are never included, and no credentials or tokens are exposed.",
    }
# timing check
