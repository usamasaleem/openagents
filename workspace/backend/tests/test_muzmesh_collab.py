"""Phase 10: bounded agent dispatch, delegation status, team-wide dispatch, presence."""
import pytest

from app.models import Channel, ChannelHumanMember, ChannelMember, EventRecord, WorkspaceMember, WorkspaceMembership, User
from tests.test_issues import two_members, _bearer  # noqa: F401
from tests.test_routing_choice import thread  # noqa: F401  (two humans, two agents, no routing model)
from tests.test_visibility import no_push  # noqa: F401


def post(client, ws, channel, source, content, metadata=None, payload=None, user=None):
    headers = _bearer(user) if user else {"X-Workspace-Token": ws["token"]}
    response = client.post("/v1/events", headers=headers, json={
        "network": ws["id"], "type": "workspace.message.posted", "source": source,
        "target": f"channel/{channel.name}", "payload": {"content": content, **(payload or {})},
        "metadata": metadata or {},
    })
    assert response.status_code == 200, response.text
    return response.json()["data"]


def agent(client, ws, channel, me, content, **metadata):
    return post(client, ws, channel, f"openagents:{me}", content, metadata)


def person(client, ws, channel, content, user="ann"):
    return post(client, ws, channel, "human:x", content, user=user)


def woke(data):
    return [t for t in data["metadata"]["target_agents"] if t != "__no_response__"]


def tasks(client, ws, channel, user="ann"):
    r = client.get(f"/v1/muzmesh/collab/delegations?network={ws['id']}&channel={channel.name}", headers=_bearer(user))
    assert r.status_code == 200, r.text
    return r.json()["data"]["delegations"]


def add_agent(db, ws, channel, name, **fields):
    db.add(WorkspaceMember(workspace_id=ws["id"], agent_name=name, owner_email="ann@acme.test", status="online", **fields))
    db.add(ChannelMember(channel_id=channel.id, agent_name=name))
    db.commit()


def ping_pong(client, ws, channel, turns):
    names = ["agent-alpha", "agent-beta"]
    return [woke(agent(client, ws, channel, names[i % 2], f"@{names[(i + 1) % 2]} your turn")) for i in range(turns)]


def notices(db, channel):
    return [e for e in db.query(EventRecord).filter(EventRecord.source == "system:workspace",
                                                    EventRecord.target == f"channel/{channel.name}")
            if (e.metadata_ or {}).get("system_notice") in ("agent_chain", "delegation_limit")]


def test_agents_stop_waking_each_other_at_the_limit(client, workspace, thread, db):
    results = ping_pong(client, workspace, thread, 20)
    assert sum(1 for r in results if r) == 8
    assert results[8:] == [[]] * 12
    assert len(notices(db, thread)) == 1


def test_a_person_speaking_starts_a_new_allowance(client, workspace, thread, db, monkeypatch):
    monkeypatch.setenv("MUZMESH_AGENT_CHAIN_LIMIT", "3")
    assert sum(1 for r in ping_pong(client, workspace, thread, 6) if r) == 3
    person(client, workspace, thread, "@agent-alpha carry on")
    assert sum(1 for r in ping_pong(client, workspace, thread, 6) if r) == 3


def test_limit_can_be_turned_off(client, workspace, thread, monkeypatch):
    monkeypatch.setenv("MUZMESH_AGENT_CHAIN_LIMIT", "0")
    assert all(ping_pong(client, workspace, thread, 12))


def test_one_agent_message_wakes_at_most_the_fan_out_limit(client, workspace, thread, db):
    for name in ("agent-c", "agent-d", "agent-e"):
        add_agent(db, workspace, thread, name)
    data = agent(client, workspace, thread, "agent-alpha", "all of you",
                 explicit_targets=["agent-beta", "agent-c", "agent-d", "agent-e"])
    assert woke(data) == ["agent-beta", "agent-c", "agent-d"]
    assert data["metadata"]["fanout_dropped"] == ["agent-e"]


def handoff(client, ws, channel, me, to, request, **extra):
    record = {"from": me, "to": to, "request": request, **extra}
    return post(client, ws, channel, f"openagents:{me}", f"@{to} {request}",
                {"handoff": record, "explicit_targets": [to]}, {"handoff": record})


def test_a_delegation_returns_its_result_to_the_parent(client, workspace, thread, db):
    add_agent(db, workspace, thread, "agent-c")
    ask = person(client, workspace, thread, "@agent-alpha design the feature")
    first = handoff(client, workspace, thread, "agent-alpha", "agent-beta", "architect it",
                    expected_output="a design note", deadline_minutes=30)
    second = handoff(client, workspace, thread, "agent-beta", "agent-c", "build it")

    root, architect, build = tasks(client, workspace, thread)
    assert (root["from"], root["to"], root["fromPerson"]) == ("ann@acme.test", "agent-alpha", True)
    assert root["messageId"] == ask["id"]
    assert architect["parentKey"] == root["key"] and build["parentKey"] == architect["key"]
    assert [architect["depth"], build["depth"]] == [1, 2]
    assert architect["expected"] == "a design note"
    assert architect["deadlineAt"] - architect["createdAt"] == 30 * 60_000
    assert [architect["status"], build["status"]] == ["open", "open"]

    agent(client, workspace, thread, "agent-c", "@agent-beta built", in_reply_to=second["id"], status_kind="completed")
    done = agent(client, workspace, thread, "agent-beta", "@agent-alpha designed",
                 in_reply_to=first["id"], status_kind="completed")
    assert woke(done) == ["agent-alpha"]
    entries = tasks(client, workspace, thread)
    # The two results coming back are not new tasks.
    assert [e["status"] for e in entries[1:]] == ["done", "done"]
    assert entries[1]["replyId"] == done["id"]


def test_a_failed_reply_and_a_stop_close_delegations(client, workspace, thread, db):
    add_agent(db, workspace, thread, "agent-c")
    first = handoff(client, workspace, thread, "agent-alpha", "agent-beta", "one")
    agent(client, workspace, thread, "agent-beta", "boom", in_reply_to=first["id"], status_kind="error")
    handoff(client, workspace, thread, "agent-alpha", "agent-c", "two")
    r = client.post("/v1/events", headers=_bearer("ann"), json={
        "network": workspace["id"], "type": "workspace.agent.control", "source": "human:ann",
        "target": "openagents:agent-c", "payload": {"action": "stop", "channel": thread.name}, "metadata": {}})
    assert r.status_code == 200, r.text
    assert [e["status"] for e in tasks(client, workspace, thread)] == ["failed", "cancelled"]


def test_the_same_handoff_twice_starts_the_work_once(client, workspace, thread):
    assert woke(handoff(client, workspace, thread, "agent-alpha", "agent-beta", "review it")) == ["agent-beta"]
    again = handoff(client, workspace, thread, "agent-alpha", "agent-beta", "review it")
    assert woke(again) == []
    assert again["metadata"]["loop_guard"] == "duplicate_delegation"
    assert [e["status"] for e in tasks(client, workspace, thread)] == ["open", "blocked"]


def test_too_many_open_delegations_are_held(client, workspace, thread, db, monkeypatch):
    monkeypatch.setenv("MUZMESH_OPEN_DELEGATION_LIMIT", "2")
    for i in range(2):
        assert woke(handoff(client, workspace, thread, "agent-alpha", "agent-beta", f"task {i}"))
    third = handoff(client, workspace, thread, "agent-alpha", "agent-beta", "task 3")
    assert woke(third) == [] and third["metadata"]["loop_guard"] == "delegation_limit"
    assert len(notices(db, thread)) == 1


def test_at_agents_asks_every_agent_in_the_thread(client, workspace, thread):
    assert sorted(woke(person(client, workspace, thread, "@agents status?"))) == ["agent-alpha", "agent-beta"]
    assert woke(person(client, workspace, thread, "what is `@agents`?")) == []


def test_three_people_and_two_agents_share_a_thread(client, workspace, thread, db, two_members):
    cat = User(email="cat@acme.test", display_name="Cat")
    db.add(cat); db.flush()
    db.add(WorkspaceMembership(workspace_id=workspace["id"], user_id=cat.id, role="member"))
    db.add(ChannelHumanMember(channel_id=thread.id, user_email="cat@acme.test"))
    db.commit()
    two_members["cat"] = {**two_members["ann"], "email": "cat@acme.test", "firebase_uid": "cat@acme.test",
                          "display_name": "Cat"}
    for user in ("ann", "ben", "cat"):
        person(client, workspace, thread, f"hello from {user}", user=user)
        assert tasks(client, workspace, thread, user=user) is not None
    handoff(client, workspace, thread, "agent-alpha", "agent-beta", "take this")
    assert [e["to"] for e in tasks(client, workspace, thread, user="cat")] == ["agent-beta"]


def test_delegations_are_hidden_from_people_outside_a_private_thread(client, workspace, thread, db, two_members):
    db.query(ChannelHumanMember).filter(ChannelHumanMember.channel_id == thread.id,
                                        ChannelHumanMember.user_email == "ben@acme.test").delete()
    db.commit()
    url = f"/v1/muzmesh/collab/delegations?network={workspace['id']}&channel={thread.name}"
    assert client.get(url, headers=_bearer("ben")).status_code == 404
    assert client.get(url).status_code == 401


def test_presence_lists_other_members_who_are_here(client, workspace, two_members):
    url = f"/v1/muzmesh/collab/presence?network={workspace['id']}"
    assert client.post(url, headers=_bearer("ann")).json()["data"]["people"] == []
    assert client.post(url, headers=_bearer("ben")).json()["data"]["people"] == [{"email": "ann@acme.test", "name": "Ann"}]
    assert client.post(url, headers={"X-Workspace-Token": workspace["token"]}).status_code != 200
