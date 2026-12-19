# -*- coding: utf-8 -*-
"""AI usage & model monitoring: ingest, visibility, aggregates, alerts, refresh."""
import time

from app.models import (
    ModelAccess,
    Node,
    NotificationRecord,
)
from tests.test_visibility import _tok, _bearer, no_push, people  # noqa: F401

NODE_TOKEN_MIA = "node-token-mia-usage"
FP_MIA = "a1b2c3d4e5f60718293a4b5c6d7e8f90"


def _node(db, ws, *, email="mia@acme.test", token=NODE_TOKEN_MIA, name="Mia's Mac"):
    node = Node(
        workspace_id=ws["id"], owner_email=email, node_key=f"key-{token}",
        token=token, name=name, hostname="mia-mac", status="online",
    )
    db.add(node)
    db.commit()
    db.refresh(node)
    return node


def _snapshot_payload(*, used=42.0, reset_at=None, error=None, status="connected", credits=None):
    reset_at = reset_at or int(time.time()) + 3600
    windows = [{
        "key": "five_hour", "label": "5-hour window",
        "usedPercent": used, "resetsAt": reset_at, "windowMinutes": 300,
    }] if used is not None else []
    account = {
        "provider": "claude_code",
        "accountFingerprint": FP_MIA,
        "label": "Claude Pro",
        "authKind": "subscription_cli",
        "snapshot": {
            "observedAt": int(time.time() * 1000),
            "planType": "pro",
            "windows": windows,
            "credits": credits,
            "health": {"status": status, **({"errorCode": error} if error else {})},
            "liveSession": {
                "sessionId": "sess-1",
                "modelId": "claude-opus-4-5",
                "modelVersion": "4.5",
                "modelReported": True,
                "reasoningEffort": {"configured": "high", "effective": "high", "source": "provider"},
                "context": {"windowSize": 200000, "usedTokens": 64000, "usedPercent": 32.0},
            },
        },
        "sync": {"collector": "claude", "lastAttemptAt": int(time.time() * 1000), "lastSuccessAt": int(time.time() * 1000)},
    }
    return {
        "accounts": [account],
        "events": [],
    }


def _event(**over):
    base = {
        "provider": "claude_code",
        "accountFingerprint": FP_MIA,
        "source": "provider_stream",
        "externalEventId": "evt-1",
        "occurredAt": int(time.time() * 1000),
        "agentName": "agent-alpha",
        "projectKey": "repo:openagents",
        "projectLabel": "OpenAgents",
        "sessionId": "sess-1",
        "model": {"id": "claude-opus-4-5", "reported": True},
        "modelReported": True,
        "reasoningEffort": {"configured": "high", "effective": "high", "source": "provider"},
        "tokens": {"input": 1200, "output": 300, "cachedRead": 800, "cacheWrite": 50},
        "context": {"windowSize": 200000, "usedTokens": 64000, "usedPercent": 32.0},
        "durationMs": 4200,
        "cost": {"amountUsd": 0.0123, "kind": "estimated", "source": "local_pricing"},
    }
    base.update(over)
    return base


def _ingest(client, payload, token=NODE_TOKEN_MIA):
    return client.post("/v1/usage/ingest", json=payload, headers={"X-Workspace-Token": token})


def test_ingest_snapshot_and_overview_normalizes_without_fabrication(client, workspace, db, people, no_push):
    _node(db, workspace)
    r = _ingest(client, _snapshot_payload(used=42.0))
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert data["accounts"] == 1 and data["snapshots"] == 1

    # Owner sees their private account with provider-reported values.
    overview = client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer("mia", workspace))
    assert overview.status_code == 200, overview.text
    body = overview.json()["data"]
    assert len(body["accounts"]) == 1
    acct = body["accounts"][0]
    assert acct["provider"] == "claude_code"
    assert acct["isOwn"] is True and acct["visibility"] == "private"
    assert acct["windows"][0]["usedPercent"] == 42.0
    assert acct["windows"][0]["remainingPercent"] == 58.0
    assert acct["windows"][0]["source"] == "provider"
    assert acct["latestActivity"]["modelId"] == "claude-opus-4-5"
    assert acct["latestActivity"]["reasoningEffortEffective"] == "high"
    assert acct["latestActivity"]["contextUsedPercent"] == 32.0
    # Unsupported metrics stay unavailable, not zero.
    assert acct["capabilities"]["actual_cost"]["status"] == "unavailable"
    assert "credits" in acct["capabilities"]

    # Teammate and admin cannot see a private personal account.
    other = client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer("adam", workspace)).json()["data"]
    assert other["accounts"] == []
    admin_view = client.get(f"/v1/usage/admin/monitoring?network={workspace['id']}", headers=_bearer("adam", workspace)).json()["data"]
    assert admin_view["accounts"] == []

    # Non-owner cannot open detail or change visibility (not even discover it).
    acct_id = acct["id"]
    # The owner can open the account details (the sheet behind the composer usage chip).
    mine = client.get(f"/v1/usage/accounts/{acct_id}?network={workspace['id']}", headers=_bearer("mia", workspace))
    assert mine.status_code == 200, mine.text
    assert mine.json()["data"]["account"]["id"] == acct_id
    assert client.get(f"/v1/usage/accounts/{acct_id}?network={workspace['id']}", headers=_bearer("adam", workspace)).status_code == 404
    forbidden = client.patch(
        f"/v1/usage/accounts/{acct_id}", json={"network": workspace["id"], "visibility": "workspace"},
        headers=_bearer("adam", workspace),
    )
    assert forbidden.status_code == 404


def test_owner_can_share_account_and_admin_monitoring_sees_shared_only(client, workspace, db, people, no_push):
    _node(db, workspace)
    assert _ingest(client, _snapshot_payload(used=10.0)).status_code == 200
    overview = client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer("mia", workspace)).json()["data"]
    acct_id = overview["accounts"][0]["id"]
    r = client.patch(
        f"/v1/usage/accounts/{acct_id}", json={"network": workspace["id"], "visibility": "workspace"},
        headers=_bearer("mia", workspace),
    )
    assert r.status_code == 200, r.text
    assert r.json()["data"]["account"]["visibility"] == "workspace"
    assert r.json()["data"]["account"]["isShared"] is True

    # Now teammate and admin see it; viewer too.
    for who in ("adam", "vic"):
        data = client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer(who, workspace)).json()["data"]
        assert [a["id"] for a in data["accounts"]] == [acct_id]
    admin_view = client.get(f"/v1/usage/admin/monitoring?network={workspace['id']}", headers=_bearer("adam", workspace)).json()["data"]
    assert [a["id"] for a in admin_view["accounts"]] == [acct_id]
    assert admin_view["byOwner"][0]["ownerEmail"] == "mia@acme.test"
    # Non-admin cannot read admin monitoring.
    assert client.get(f"/v1/usage/admin/monitoring?network={workspace['id']}", headers=_bearer("mia", workspace)).status_code == 403

    # The admin can manage a shared account, but personal private accounts stay owner-only.
    r = client.patch(
        f"/v1/usage/accounts/{acct_id}", json={"network": workspace["id"], "visibility": "private"},
        headers=_bearer("adam", workspace),
    )
    assert r.status_code == 200
    # Owner gets it back private; admin loses it immediately.
    assert client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer("adam", workspace)).json()["data"]["accounts"] == []


def test_ingest_events_are_idempotent_and_aggregated(client, workspace, db, people, no_push):
    _node(db, workspace)
    payload = {**_snapshot_payload(), "events": [_event()]}
    first = _ingest(client, payload).json()["data"]
    assert first["eventsCreated"] == 1 and first["eventsDuplicate"] == 0
    second = _ingest(client, payload).json()["data"]
    assert second["eventsCreated"] == 0 and second["eventsDuplicate"] == 1

    # Different event, different model.
    third = _ingest(client, {**_snapshot_payload(), "events": [_event(
        externalEventId="evt-2", model={"id": "claude-sonnet-4-5"}, modelReported=True,
        tokens={"input": 500, "output": 100, "cachedRead": 0, "cacheWrite": 0},
        cost={"amountUsd": 0.02, "kind": "provider_reported", "source": "provider"},
        source="local_history",
    )]}).json()["data"]
    assert third["eventsCreated"] == 1

    overview = client.get(f"/v1/usage/overview?network={workspace['id']}&range=7d", headers=_bearer("mia", workspace)).json()["data"]
    totals = overview["summary"]["totals"]
    assert totals["events"] == 2
    assert totals["inputTokens"] == 1700
    assert totals["outputTokens"] == 400
    assert totals["cachedReadTokens"] == 800
    assert totals["cacheWriteTokens"] == 50
    assert totals["totalTokens"] == 2950
    assert totals["estimatedCostUsd"] == 0.0123
    assert totals["providerReportedCostUsd"] == 0.02
    assert totals["sessions"] == 1
    assert overview["summary"]["byAgent"][0]["agentName"] == "agent-alpha"
    assert overview["summary"]["byProject"][0]["projectKey"] == "repo:openagents"
    models = {m["modelId"]: m for m in overview["summary"]["modelDistribution"]}
    assert set(models) == {"claude-opus-4-5", "claude-sonnet-4-5"}
    assert models["claude-sonnet-4-5"]["share"] == round(600 / 2950, 4)
    assert len(overview["summary"]["history"]) >= 7
    assert overview["summary"]["history"][-1]["events"] == 2
    assert overview["planes"]["providerReported"]["accountCount"] == 1
    assert overview["planes"]["locallyRecorded"]["events"] == 2

    # Filters narrow both activity and accounts appropriately.
    filtered = client.get(f"/v1/usage/overview?network={workspace['id']}&provider=codex", headers=_bearer("mia", workspace)).json()["data"]
    assert filtered["accounts"] == [] and filtered["summary"]["totals"]["events"] == 0

    # Agent widget shows the latest model/context for that agent.
    widget = client.get(f"/v1/usage/agents/agent-alpha/summary?network={workspace['id']}", headers=_bearer("mia", workspace)).json()["data"]
    assert widget["activity"]["modelId"] is not None
    assert widget["summary24h"]["events"] == 2
    assert len(widget["accounts"]) == 1

    # Another teammate must not see Mia's private activity aggregates.
    other = client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer("adam", workspace)).json()["data"]
    assert other["summary"]["totals"]["events"] == 0


def test_alerts_thresholds_dedupe_and_reset(client, workspace, db, people, no_push):
    _node(db, workspace)
    reset_at = int(time.time()) + 3600
    assert _ingest(client, _snapshot_payload(used=76.0, reset_at=reset_at)).status_code == 200
    notes = db.query(NotificationRecord).filter_by(workspace_id=workspace["id"], recipient_email="mia@acme.test").all()
    assert len(notes) == 1
    assert notes[0].kind == "usage" and "76" in notes[0].title
    assert notes[0].link_url and notes[0].link_url.startswith("/usage?account=")
    assert notes[0].priority == "normal"

    # Same snapshot/cycling again does not notify twice.
    assert _ingest(client, _snapshot_payload(used=76.0, reset_at=reset_at)).status_code == 200
    db.expire_all()
    assert db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").count() == 1

    # Crossing 90 and 100 fires each threshold once.
    assert _ingest(client, _snapshot_payload(used=100.0, reset_at=reset_at)).status_code == 200
    db.expire_all()
    notes = db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").order_by(NotificationRecord.created_at.asc()).all()
    assert len(notes) == 3
    assert any("crossed 90%" in n.title for n in notes)
    assert any("crossed 100%" in n.title for n in notes)

    # New cycle (later resetAt, low utilization) emits one reset notification.
    assert _ingest(client, _snapshot_payload(used=5.0, reset_at=reset_at + 18000)).status_code == 200
    db.expire_all()
    notes = db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").all()
    assert len(notes) == 4
    assert any("reset" in n.title.lower() for n in notes)


def test_usage_alerts_stay_out_of_the_inbox(client, workspace, db, people, no_push):
    _node(db, workspace)
    assert _ingest(client, _snapshot_payload(used=92.0)).status_code == 200
    assert db.query(NotificationRecord).filter_by(kind="usage").count() > 0
    inbox = client.get(f"/v1/notifications?network={workspace['id']}", headers=_bearer("mia", workspace)).json()["data"]
    assert inbox == {"notifications": [], "unread_count": 0}


def test_alert_preferences_filter_recipient_notifications(client, workspace, db, people, no_push):
    _node(db, workspace)
    reset_at = int(time.time()) + 3600
    r = client.put(
        "/v1/usage/notification-prefs",
        json={"network": workspace["id"], "prefs": {"thresholds": [90], "resets": False}},
        headers=_bearer("mia", workspace),
    )
    assert r.status_code == 200, r.text
    assert r.json()["data"]["prefs"]["thresholds"] == [90]

    assert _ingest(client, _snapshot_payload(used=80.0, reset_at=reset_at)).status_code == 200
    assert db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").count() == 0
    assert _ingest(client, _snapshot_payload(used=92.0, reset_at=reset_at)).status_code == 200
    db.expire_all()
    assert db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").count() == 1
    assert client.get(f"/v1/usage/notification-prefs?network={workspace['id']}", headers=_tok(workspace)).json()["data"]["persisted"] is False
    assert client.put("/v1/usage/notification-prefs", json={"network": workspace["id"], "prefs": {}}, headers=_tok(workspace)).status_code == 403


def test_health_alerts_rate_limit_auth_and_spend(client, workspace, db, people, no_push):
    _node(db, workspace)
    # Rate limit fires once per cooldown.
    p = _snapshot_payload(used=None, status="rate_limited", error="rate_limited", credits={"remainingUsd": 1.5, "balanceCurrency": "USD"})
    assert _ingest(client, p).status_code == 200
    assert _ingest(client, p).status_code == 200
    db.expire_all()
    notes = db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").all()
    assert len(notes) == 1 and "rate limited" in notes[0].title.lower()

    # Recovery re-arms auth expiry.
    assert _ingest(client, _snapshot_payload(used=1.0, status="connected")).status_code == 200
    p2 = _snapshot_payload(used=None, status="auth_expired", error="auth_expired")
    assert _ingest(client, p2).status_code == 200
    db.expire_all()
    notes = db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").order_by(NotificationRecord.created_at.asc()).all()
    assert len(notes) == 2 and any("expired" in n.title.lower() for n in notes)

    # Spend threshold from prefs on a provider-reported usedUsd window.
    client.put(
        "/v1/usage/notification-prefs",
        json={"network": workspace["id"], "prefs": {"spendThresholdUsd": 10}},
        headers=_bearer("mia", workspace),
    )
    p3 = _snapshot_payload(used=None, status="connected")
    p3["accounts"][0]["provider"] = "openrouter"
    p3["accounts"][0]["authKind"] = "api_key"
    p3["accounts"][0]["snapshot"]["windows"] = [{
        "key": "key_limit", "label": "Key spend limit", "usedPercent": 75.0,
        "usedUsd": 12.5, "limitUsd": 20.0, "limitRemainingUsd": 7.5, "period": "monthly",
    }]
    # Single node account fingerprint is reused for the openrouter provider key.
    assert _ingest(client, p3).status_code == 200
    db.expire_all()
    notes = db.query(NotificationRecord).filter_by(recipient_email="mia@acme.test").all()
    assert any("API spend" in n.title for n in notes)


def test_server_model_access_refresh_openrouter_and_deepseek(client, workspace, db, people, no_push, monkeypatch):
    import httpx

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "openrouter" in url and url.endswith("/key"):
            return httpx.Response(200, json={"data": {
                "label": "sk-or-prod", "limit": 20.0, "limit_remaining": 5.0,
                "usage": 15.0, "usage_daily": 1.0, "usage_weekly": 4.0, "usage_monthly": 15.0,
                "is_free_tier": False, "limit_reset": "monthly",
            }})
        if "openrouter" in url and url.endswith("/credits"):
            return httpx.Response(200, json={"data": {"total_credits": 50.0, "total_usage": 15.0}})
        if "deepseek" in url and url.endswith("/user/balance"):
            return httpx.Response(200, json={
                "is_available": True,
                "balance_infos": [{"currency": "CNY", "total_balance": "12.34", "granted_balance": "0", "topped_up_balance": "12.34"}],
            })
        return httpx.Response(404, json={})

    real_client = httpx.AsyncClient

    def fake_client(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", fake_client)

    for provider, key in (("openrouter", "sk-or-secret-key"), ("deepseek", "sk-ds-secret-key")):
        r = client.post("/v1/model-access", json={
            "network": workspace["id"], "provider": provider, "api_key": key,
            "label": f"{provider} key", "created_by": "adam@acme.test",
        }, headers=_tok(workspace))
        assert r.status_code == 200, r.text

    r = client.post("/v1/usage/refresh", json={"network": workspace["id"]}, headers=_bearer("mia", workspace))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["serverAccountsRefreshed"] == 2

    overview = client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer("mia", workspace)).json()["data"]
    accounts = {a["provider"]: a for a in overview["accounts"]}
    assert set(accounts) == {"openrouter", "deepseek"}
    or_account = accounts["openrouter"]
    assert or_account["scope"] == "workspace" and or_account["visibility"] == "workspace"
    # Server key is never returned anywhere in serialized output.
    assert "sk-or-secret-key" not in str(overview)
    assert "sk-ds-secret-key" not in str(overview)
    win = or_account["windows"][0]
    assert win["key"] == "key_limit"
    assert win["usedPercent"] == 75.0 and win["limitUsd"] == 20.0 and win["limitRemainingUsd"] == 5.0
    assert or_account["credits"]["remainingUsd"] == 35.0
    assert or_account["health"]["status"] == "connected"
    ds = accounts["deepseek"]
    assert ds["credits"]["balance"] == 12.34 and ds["credits"]["balanceCurrency"] == "CNY"
    # DeepSeek exposes balance only; no quota window is fabricated.
    assert ds["windows"] == []
    assert ds["capabilities"]["subscription_windows"]["status"] == "unavailable"
    # Shared workspace accounts are visible to admins and in admin monitoring.
    admin_view = client.get(f"/v1/usage/admin/monitoring?network={workspace['id']}", headers=_bearer("adam", workspace)).json()["data"]
    assert {a["provider"] for a in admin_view["accounts"]} == {"openrouter", "deepseek"}


def test_manual_refresh_enqueues_usage_refresh_for_owner_devices_only(client, workspace, db, people, no_push):
    from app.models import (
    NodeCommand,
)
    mine = _node(db, workspace, email="mia@acme.test", token="node-mia-refresh")
    _node(db, workspace, email="adam@acme.test", token="node-adam-refresh")
    r = client.post("/v1/usage/refresh", json={"network": workspace["id"]}, headers=_bearer("mia", workspace))
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert data["devicesRequested"] == 1 and data["deviceIds"] == [str(mine.id)]
    cmds = db.query(NodeCommand).filter_by(node_id=mine.id).all()
    assert [c.action for c in cmds] == ["usage_refresh"]
    # The command action is accepted by the normal enqueue endpoint too.
    r = client.post(f"/v1/nodes/{mine.id}/commands", json={"action": "usage_refresh", "args": {}}, headers=_bearer("mia", workspace))
    assert r.status_code == 200, r.text



def test_agent_widget_never_falls_back_to_other_accounts(client, workspace, db, people, no_push):
    """A thread with an agent that has used no account must not show someone else's limits."""
    _node(db, workspace)
    assert _ingest(client, _snapshot_payload(used=42.0)).status_code == 200
    unscoped = client.get(f"/v1/usage/widget?network={workspace['id']}", headers=_bearer("mia", workspace)).json()["data"]
    assert len(unscoped["accounts"]) == 1
    scoped = client.get(f"/v1/usage/widget?network={workspace['id']}&agent=some-agent", headers=_bearer("mia", workspace)).json()["data"]
    assert scoped["accounts"] == []


def test_windows_merge_newest_wins_and_expired_are_dropped():
    from datetime import datetime, timedelta, timezone
    from app.muzmesh.usage.service import merge_windows
    now = datetime.now(timezone.utc)
    t = lambda m: (now - timedelta(minutes=m)).isoformat()
    future = int(now.timestamp()) + 3600
    old = [{"key": "seven_day", "usedPercent": 40.0, "resetsAt": future, "observedAt": t(30)},
           {"key": "five_hour", "usedPercent": 90.0, "resetsAt": int(now.timestamp()) - 5, "observedAt": t(60)}]
    new = [{"key": "seven_day", "usedPercent": 41.0, "resetsAt": future, "observedAt": t(2)}]
    merged = {w["key"]: w for w in merge_windows(old, new, now - timedelta(minutes=30), now, now)}
    assert merged["seven_day"]["usedPercent"] == 41.0       # the fresher report
    assert "five_hour" not in merged                         # its reset has passed
    # a computer with older data cannot overwrite a newer number
    stale = [{"key": "seven_day", "usedPercent": 10.0, "resetsAt": future, "observedAt": t(90)}]
    kept = merge_windows(new, stale, now, now - timedelta(minutes=90), now)
    assert kept[0]["usedPercent"] == 41.0


def test_older_report_from_another_computer_does_not_replace_the_newer_snapshot(client, workspace, db, people, no_push):
    _node(db, workspace)
    newer = _snapshot_payload(used=42.0)
    assert _ingest(client, newer).status_code == 200
    older = _snapshot_payload(used=None)                      # another computer: no limits, older clock
    older["accounts"][0]["snapshot"]["observedAt"] = int(time.time() * 1000) - 3_600_000
    assert _ingest(client, older).status_code == 200
    acct = client.get(f"/v1/usage/overview?network={workspace['id']}", headers=_bearer("mia", workspace)).json()["data"]["accounts"][0]
    assert [w["usedPercent"] for w in acct["windows"]] == [42.0]


def test_headroom_links_agents_to_their_account_and_never_guesses(client, workspace, db, people, no_push):
    _node(db, workspace)
    payload = _snapshot_payload(used=30.0)
    payload["accounts"][0]["snapshot"]["windows"].append({
        "key": "seven_day", "label": "Weekly", "usedPercent": 70.0,
        "resetsAt": int(time.time()) + 86400, "windowMinutes": 10080,
    })
    payload["events"] = [_event(agentName="agent-alpha")]
    assert _ingest(client, payload).status_code == 200

    mine = client.get(f"/v1/usage/headroom?network={workspace['id']}", headers=_bearer("mia", workspace))
    assert mine.status_code == 200, mine.text
    alpha = mine.json()["data"]["agents"]["agent-alpha"]
    # The tighter (weekly) window decides, straight from the provider's numbers.
    assert alpha["headroom"] == 30.0
    assert alpha["basis"] == "provider" and alpha["limitedBy"] == "seven_day"
    assert alpha["fiveHourUsedPercent"] == 30.0 and alpha["weeklyUsedPercent"] == 70.0

    # A private account never shows through an agent to a teammate.
    theirs = client.get(f"/v1/usage/headroom?network={workspace['id']}", headers=_bearer("adam", workspace)).json()["data"]
    assert theirs["agents"] == {}


def test_headroom_is_unknown_without_provider_windows():
    from app.muzmesh.usage.aggregate import account_headroom
    card = {"id": "a1", "provider": "claude_code", "windows": [], "health": {"status": "connected"}}
    assert account_headroom(card)["basis"] == "unknown" and account_headroom(card)["headroom"] is None
    card = {"id": "a1", "provider": "claude_code", "health": {"status": "auth_required"},
            "windows": [{"key": "five_hour", "usedPercent": 10}]}
    assert account_headroom(card)["headroom"] is None
