# -*- coding: utf-8 -*-
"""Slash commands: who may run what, validation, confirmation, audit, results."""
import time
import uuid

import pytest

from app.models import AgentGrant, EventRecord, WorkspaceMember
from app.muzmesh.commands import policy
from app.muzmesh.commands.models import CommandAudit
from tests.test_visibility import _bearer, _tok, no_push, people  # noqa: F401


# ---------------------------------------------------------------- policy (pure)

def _auth(**kw):
    base = dict(role="member", email="mia@acme.test", machine=False, agent_owner="mia@acme.test",
                agent_visibility="personal", has_admin_grant=False)
    base.update(kw)
    return policy.authorize(**base)


def test_policy_roles():
    assert _auth().allowed                                                        # own agent
    assert not _auth(role="viewer").allowed                                       # viewers never
    assert not _auth(machine=True).allowed                                        # machine token never
    assert not _auth(email=None).allowed
    assert not _auth(agent_owner="adam@acme.test").allowed                        # someone else's personal agent
    assert not _auth(agent_owner=None).allowed                                    # member on a shared agent
    assert not _auth(agent_owner="adam@acme.test", agent_visibility="team").allowed
    assert _auth(role="admin", agent_owner=None).allowed                          # admin on a shared agent
    assert _auth(role="owner", agent_owner="adam@acme.test", agent_visibility="team").allowed


def test_policy_admin_needs_explicit_grant_for_personal_agents():
    other = dict(role="admin", agent_owner="mia@acme.test", email="adam@acme.test")
    assert not policy.authorize(machine=False, agent_visibility="personal", has_admin_grant=False, **other).allowed
    ok = policy.authorize(machine=False, agent_visibility="personal", has_admin_grant=True, **other)
    assert ok.allowed and ok.reason == "admin_granted"
    # Owner-only commands (usage, config) stay with the agent's owner even with a grant.
    assert not policy.authorize(machine=False, agent_visibility="personal", has_admin_grant=True,
                                owner_only=True, **other).allowed
    assert _auth(owner_only=True).allowed                                          # the owner can


def test_policy_validation():
    assert policy.validate_command("status", "").allowed
    for bad in ("", "a b", "../x", "-rf", "a;b", "$(x)"):
        assert not policy.validate_command(bad, "").allowed, bad
    for blocked in ("login", "LOGOUT", "exit", "quit", "bash", "sh", "exec", "Terminal", "sudo", "python", "curl"):
        assert not policy.validate_command(blocked, "").allowed, blocked
    assert not policy.validate_command("compact", "a\nb").allowed
    assert not policy.validate_command("compact", "a\x00b").allowed
    assert not policy.validate_command("compact", "x" * 4001).allowed
    assert policy.validate_command("compact", "focus on the tests\tplease").allowed


def test_policy_destructive_and_catalog():
    for n in ("clear", "new", "reset", "/clear", "rewind", "undo", "delete-thread"):
        assert policy.is_destructive(n), n
    for n in ("status", "model", "compact", "help", "review"):
        assert not policy.is_destructive(n), n
    assert policy.is_owner_only("usage") and policy.is_owner_only("config") and not policy.is_owner_only("model")
    cat = {"commands": [{"name": "review", "supported": True}, {"name": "tui", "supported": False},
                        {"name": "mcp", "supported": False}]}
    assert policy.check_against_catalog("status", None).allowed                    # universal without a catalog
    assert not policy.check_against_catalog("review", None).allowed                # native needs a catalog
    assert policy.check_against_catalog("review", cat).allowed
    assert not policy.check_against_catalog("tui", cat).allowed                    # terminal-only
    assert not policy.check_against_catalog("rm-everything", cat).allowed          # not offered by the agent
    assert not policy.check_against_catalog("mcp", cat).allowed                    # agent says unsupported
    assert policy.check_against_catalog("new", None).allowed                       # alias of clear


# ---------------------------------------------------------------- API

def _agent(db, ws, name, owner, visibility="personal", status="online"):
    db.add(WorkspaceMember(workspace_id=ws["id"], agent_name=name, agent_type="claude",
                           owner_email=owner, visibility=visibility, status=status))
    db.commit()


def _run(client, ws, who, agent, command, args="", confirm=False, channel=None):
    return client.post("/v1/muzmesh/commands/run", json={
        "network": ws["id"], "agent": agent, "channel": channel or ws["channel"]["name"],
        "command": command, "args": args, "confirm": confirm}, headers=_bearer(who, ws))


def _controls(db, ws):
    return db.query(EventRecord).filter(EventRecord.network_id == ws["id"],
                                        EventRecord.type == "workspace.agent.control").all()


def _audits(db, ws):
    return db.query(CommandAudit).filter(CommandAudit.workspace_id == ws["id"]).order_by(CommandAudit.created_at).all()


def test_member_runs_command_on_own_agent_and_it_is_audited(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    r = _run(client, workspace, "mia", "mia-claude", "status")
    assert r.status_code == 200, r.text
    rid = r.json()["data"]["requestId"]
    ctl = [e for e in _controls(db, workspace) if (e.payload or {}).get("action") == "command.run"]
    assert len(ctl) == 1
    p = ctl[0].payload
    assert (p["command"], p["args"], p["request_id"], p["channel"]) == ("status", "", rid, workspace["channel"]["name"])
    assert ctl[0].target == "openagents:mia-claude"
    a = _audits(db, workspace)
    assert len(a) == 1 and a[0].decision == "allowed" and a[0].actor_email == "mia@acme.test" and a[0].request_id == rid


@pytest.mark.parametrize("who,expect", [("vic", 403), ("mia", 403)])
def test_denied_commands_are_refused_and_logged(client, db, workspace, people, who, expect):
    _agent(db, workspace, "adam-claude", "adam@acme.test")
    r = _run(client, workspace, who, "adam-claude", "status")
    assert r.status_code == expect, r.text
    assert not [e for e in _controls(db, workspace) if (e.payload or {}).get("action") == "command.run"]
    a = _audits(db, workspace)
    assert a and a[-1].decision == "denied"


def test_machine_token_cannot_run_commands(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    r = client.post("/v1/muzmesh/commands/run", json={
        "network": workspace["id"], "agent": "mia-claude", "channel": workspace["channel"]["name"], "command": "status"},
        headers=_tok(workspace))
    assert r.status_code == 403


def test_admin_needs_a_grant_for_a_personal_agent(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    assert _run(client, workspace, "adam", "mia-claude", "status").status_code == 403
    db.add(AgentGrant(workspace_id=workspace["id"], agent_name="mia-claude", grantee_email="adam@acme.test",
                      granted_by="mia@acme.test"))
    db.commit()
    assert _run(client, workspace, "adam", "mia-claude", "status").status_code == 200
    assert _run(client, workspace, "adam", "mia-claude", "usage").status_code == 403      # owner-only


def test_admin_runs_on_shared_agent_member_cannot(client, db, workspace, people):
    _agent(db, workspace, "team-bot", None)
    assert _run(client, workspace, "adam", "team-bot", "status").status_code == 200
    assert _run(client, workspace, "mia", "team-bot", "status").status_code == 403


def test_destructive_needs_confirmation_and_logs_only_when_confirmed(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    r = _run(client, workspace, "mia", "mia-claude", "clear")
    assert r.status_code == 409 and r.json()["data"]["reason"] == "confirmation_required"
    assert not [e for e in _controls(db, workspace) if (e.payload or {}).get("action") == "command.run"]
    assert _audits(db, workspace) == []
    r = _run(client, workspace, "mia", "mia-claude", "reset", confirm=True)               # alias
    assert r.status_code == 200
    a = _audits(db, workspace)
    assert len(a) == 1 and a[0].destructive and a[0].confirmed and a[0].command == "clear"


@pytest.mark.parametrize("command,args", [("bash", ""), ("login", ""), ("sh", "-c id"), ("status", "a\nb"),
                                         ("a;b", ""), ("compact", "x" * 5000)])
def test_dangerous_or_malformed_input_is_rejected(client, db, workspace, people, command, args):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    r = _run(client, workspace, "mia", "mia-claude", command, args)
    assert r.status_code == 400, r.text
    assert not [e for e in _controls(db, workspace) if (e.payload or {}).get("action") == "command.run"]


def test_native_commands_only_from_the_agents_published_list(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    assert _run(client, workspace, "mia", "mia-claude", "review").status_code == 400      # no catalog yet
    db.add(EventRecord(id=str(uuid.uuid4()), network_id=workspace["id"], type="workspace.message.posted",
                       source="openagents:mia-claude", target=f"channel/{workspace['channel']['name']}",
                       payload={"content": "x", "message_type": "runtime_catalog"},
                       metadata_={"runtime_catalog": {"runtime": "claude", "commands": [
                           {"name": "review", "description": "Review", "supported": True},
                           {"name": "tui", "description": "Terminal only", "supported": False}]}},
                       timestamp=int(time.time() * 1000)))
    db.commit()
    assert _run(client, workspace, "mia", "mia-claude", "review", "this branch").status_code == 200
    assert _run(client, workspace, "mia", "mia-claude", "tui").status_code == 400
    assert _run(client, workspace, "mia", "mia-claude", "deploy-prod").status_code == 400
    cat = client.get(f"/v1/muzmesh/commands/agents/mia-claude/catalog?network={workspace['id']}",
                     headers=_bearer("mia", workspace)).json()["data"]
    assert cat["canRun"] and not cat["stale"] and {c["name"] for c in cat["commands"]} >= {"review", "tui"}


def test_catalog_hides_what_the_person_cannot_run(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    names = lambda who: {c["name"] for c in client.get(  # noqa: E731
        f"/v1/muzmesh/commands/agents/mia-claude/catalog?network={workspace['id']}",
        headers=_bearer(who, workspace)).json()["data"]["commands"]}
    assert "usage" in names("mia") and "clear" in names("mia")
    vic = client.get(f"/v1/muzmesh/commands/agents/mia-claude/catalog?network={workspace['id']}",
                     headers=_bearer("vic", workspace)).json()["data"]
    assert vic["canRun"] is False and vic["commands"] == []


def test_offline_agent_is_refused(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test", status="offline")
    r = _run(client, workspace, "mia", "mia-claude", "status")
    assert r.status_code == 409 and r.json()["data"]["reason"] == "agent_offline"


def test_result_pending_then_done_updates_audit(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    rid = _run(client, workspace, "mia", "mia-claude", "status").json()["data"]["requestId"]
    url = f"/v1/muzmesh/commands/result/{rid}?network={workspace['id']}&agent=mia-claude"
    assert client.get(url, headers=_bearer("mia", workspace)).json()["data"]["state"] == "pending"
    assert client.get(url, headers=_bearer("vic", workspace)).status_code == 403          # someone else's
    db.add(EventRecord(id=str(uuid.uuid4()), network_id=workspace["id"], type="workspace.message.posted",
                       source="openagents:mia-claude", target=f"channel/{workspace['channel']['name']}",
                       payload={"content": "ok", "message_type": "command_result"},
                       metadata_={"command_result": {"request_id": rid, "command": "status", "status": "ok",
                                                      "kind": "status", "message": "fine", "data": {}}},
                       timestamp=int(time.time() * 1000)))
    db.commit()
    d = client.get(url, headers=_bearer("mia", workspace)).json()["data"]
    assert d["state"] == "done" and d["status"] == "ok"
    assert _audits(db, workspace)[0].outcome == "ok"


def test_audit_log_visibility(client, db, workspace, people):
    _agent(db, workspace, "mia-claude", "mia@acme.test")
    _agent(db, workspace, "adam-claude", "adam@acme.test")
    _run(client, workspace, "mia", "mia-claude", "status")
    _run(client, workspace, "adam", "adam-claude", "model")
    _run(client, workspace, "mia", "adam-claude", "status")                                # denied
    get = lambda who: client.get(f"/v1/muzmesh/commands/audit?network={workspace['id']}",  # noqa: E731
                                 headers=_bearer(who, workspace))
    assert {e["actor"] for e in get("mia").json()["data"]["entries"]} == {"mia@acme.test"}
    assert len(get("adam").json()["data"]["entries"]) == 3
    assert get("vic").json()["data"]["entries"] == []
    assert client.get(f"/v1/muzmesh/commands/audit?network={workspace['id']}", headers=_tok(workspace)).status_code == 403
