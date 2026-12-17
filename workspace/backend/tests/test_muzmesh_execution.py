# -*- coding: utf-8 -*-
"""Personal-computer execution: the target resolver, the status endpoints, and device isolation."""
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.models import Node, WorkspaceMember
from app.muzmesh.execution import targets
from tests.test_visibility import _bearer, _tok, no_push, people  # noqa: F401

TIMEOUT = timedelta(seconds=90)
NOW = datetime.now(timezone.utc)


def _node(**kw):
    base = dict(id=uuid.uuid4(), owner_email="mia@acme.test", name="Mia MacBook", hostname="mia-mac", os="darwin",
                last_heartbeat=NOW, status="online")
    base.update(kw)
    return SimpleNamespace(**base)


def _agent(node=None, **kw):
    base = dict(agent_name="mia-claude", owner_email="mia@acme.test", status="online", node_id=getattr(node, "id", None),
                presence_state=None, queue_depth=0, busy_channels=None, agent_type="claude")
    base.update(kw)
    return SimpleNamespace(**base)


# ------------------------------------------------------------- resolver (pure)

def test_ready_busy_and_offline_states():
    n = _node()
    assert targets.resolve(_agent(n), n, NOW, TIMEOUT).state == targets.READY
    assert targets.resolve(_agent(n, presence_state="working"), n, NOW, TIMEOUT).state == targets.BUSY
    assert targets.resolve(_agent(n, queue_depth=2), n, NOW, TIMEOUT).can_run          # queues, still the same computer
    assert targets.resolve(_agent(n, status="offline"), n, NOW, TIMEOUT).state == targets.AGENT_OFFLINE
    stale = _node(last_heartbeat=NOW - timedelta(minutes=10))
    t = targets.resolve(_agent(stale), stale, NOW, TIMEOUT)
    assert (t.state, t.can_run) == (targets.DEVICE_OFFLINE, False)


def test_offline_device_never_falls_back():
    stale = _node(last_heartbeat=NOW - timedelta(hours=1))
    t = targets.resolve(_agent(stale), stale, NOW, TIMEOUT)
    assert not t.can_run and t.kind == targets.PERSONAL and "never runs anywhere else" in t.message


def test_unbound_and_mismatched_agents_do_not_run():
    assert targets.resolve(_agent(None), None, NOW, TIMEOUT).state == targets.NO_DEVICE
    n = _node(owner_email="adam@acme.test")
    t = targets.resolve(_agent(n), n, NOW, TIMEOUT)
    assert (t.state, t.can_run) == (targets.MISMATCH, False)


def test_cloud_target_is_declared_but_not_available():
    t = targets.RESOLVERS[targets.CLOUD](_agent(), None, NOW, TIMEOUT)
    assert (t.kind, t.state, t.can_run) == (targets.CLOUD, targets.NOT_AVAILABLE, False)


def test_runtime_state():
    rt = [{"type": "claude", "installed": True, "ready": True}, {"type": "codex", "installed": True, "ready": False}]
    assert targets.runtime_state(rt, "claude")[0] == "ready"
    assert targets.runtime_state(rt, "codex")[0] == "not_signed_in"
    assert targets.runtime_state([], "claude")[0] == "unknown"
    assert targets.runtime_state([{"type": "codex", "installed": False}], "codex")[0] == "not_installed"


# ------------------------------------------------------------- endpoints and isolation

def _add_device(db, ws, email, *, name, online=True, runtimes=None, token=None):
    n = Node(workspace_id=ws["id"], owner_email=email, node_key=f"key-{name}", name=name, hostname=name, os="darwin",
             token=token or f"tok-{name}", status="online" if online else "offline",
             last_heartbeat=datetime.now(timezone.utc) if online else datetime.now(timezone.utc) - timedelta(hours=2),
             runtimes=runtimes or [], agents=[])
    db.add(n)
    db.flush()
    return n


def _add_agent(db, ws, name, owner, node, atype="claude", visibility="personal", status="online"):
    db.add(WorkspaceMember(workspace_id=ws["id"], agent_name=name, owner_email=owner, node_id=str(node.id),
                           agent_type=atype, visibility=visibility, status=status, role="member"))
    db.flush()


RT = [{"type": "claude", "installed": True, "ready": True, "version": "1"},
      {"type": "codex", "installed": True, "ready": True, "version": "1"}]


def test_mine_lists_only_my_computers(client, workspace, people, db):
    ws = workspace
    mia = _add_device(db, ws, "mia@acme.test", name="mia-mac", runtimes=RT)
    adam = _add_device(db, ws, "adam@acme.test", name="adam-win", runtimes=RT)
    _add_agent(db, ws, "mia-claude", "mia@acme.test", mia)
    _add_agent(db, ws, "adam-claude", "adam@acme.test", adam)
    db.commit()

    r = client.get(f"/v1/muzmesh/execution/mine?network={ws['id']}", headers=_bearer("mia", ws))
    d = r.json()["data"]
    assert [x["name"] for x in d["devices"]] == ["mia-mac"]
    by = {p["type"]: p for p in d["providers"]}
    assert by["claude"]["state"] == "ready" and by["claude"]["agent"] == "mia-claude"
    assert by["codex"]["state"] == "no_agent"                 # computer is ready, no Codex agent yet
    assert "adam" not in r.text

    r2 = client.get(f"/v1/muzmesh/execution/mine?network={ws['id']}", headers=_bearer("adam", ws))   # an admin sees only their own
    assert [x["name"] for x in r2.json()["data"]["devices"]] == ["adam-win"]
    assert "mia" not in r2.text


def test_mine_says_when_the_computer_is_off_or_unpaired(client, workspace, people, db):
    ws = workspace
    d = client.get(f"/v1/muzmesh/execution/mine?network={ws['id']}", headers=_bearer("mia", ws)).json()["data"]
    assert {p["state"] for p in d["providers"]} == {"no_device"}
    mia = _add_device(db, ws, "mia@acme.test", name="mia-mac", online=False, runtimes=RT)
    _add_agent(db, ws, "mia-claude", "mia@acme.test", mia, status="offline")
    db.commit()
    d = client.get(f"/v1/muzmesh/execution/mine?network={ws['id']}", headers=_bearer("mia", ws)).json()["data"]
    by = {p["type"]: p for p in d["providers"]}
    assert by["claude"]["state"] == "device_offline" and not by["claude"]["canRun"]
    assert by["codex"]["state"] == "device_offline"


def test_machine_token_cannot_read_my_computers(client, workspace, people):
    r = client.get(f"/v1/muzmesh/execution/mine?network={workspace['id']}", headers=_tok(workspace))
    assert r.json()["code"] != 0


def test_agent_target_hides_others_devices_and_unshared_agents(client, workspace, people, db):
    ws = workspace
    mia = _add_device(db, ws, "mia@acme.test", name="mia-mac", runtimes=RT)
    _add_agent(db, ws, "mia-claude", "mia@acme.test", mia)
    db.commit()
    own = client.get(f"/v1/muzmesh/execution/agents/mia-claude?network={ws['id']}", headers=_bearer("mia", ws)).json()["data"]
    assert own["ownedByYou"] and own["computer"]["name"] == "mia-mac" and own["state"] == "ready"
    for who in ("adam", "vic"):     # admin and viewer: no grant, so the agent does not exist for them
        r = client.get(f"/v1/muzmesh/execution/agents/mia-claude?network={ws['id']}", headers=_bearer(who, ws))
        assert r.json()["code"] != 0 and "mia-mac" not in r.text


def test_nobody_else_can_manage_my_computer(client, workspace, people, db):
    ws = workspace
    mia = _add_device(db, ws, "mia@acme.test", name="mia-mac", runtimes=RT)
    adam = _add_device(db, ws, "adam@acme.test", name="adam-win", runtimes=RT, token="adam-machine-token")
    db.commit()
    url = lambda n: f"/v1/nodes/{n.id}/commands"
    body = {"action": "start_agent", "args": {"name": "mia-claude"}}
    # an admin does not inherit control of a member's computer
    r = client.post(url(mia), json=body, headers=_bearer("adam", ws))
    assert r.status_code == 403, (r.status_code, r.text)
    # another computer's own credential does not work either
    r = client.post(url(mia), json=body, headers={"X-Workspace-Token": "adam-machine-token"})
    assert r.status_code == 403, (r.status_code, r.text)
    # the workspace token (shared by the web client) alone is not a device credential
    r = client.post(url(mia), json=body, headers=_tok(ws))
    assert r.status_code == 403, (r.status_code, r.text)
    # the owner can
    r = client.post(url(mia), json=body, headers=_bearer("mia", ws))
    assert r.status_code == 200 and r.json()["code"] == 0
    # and revoking removes the device's credential
    assert client.delete(f"/v1/nodes/{adam.id}", headers=_bearer("mia", ws)).json().get("code") != 0
    assert client.delete(f"/v1/nodes/{mia.id}", headers=_bearer("mia", ws)).json()["code"] == 0
