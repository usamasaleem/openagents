"""AG-UI and A2A endpoints, with the agent's answer stubbed."""

import json

import pytest

from app.muzmesh.agui import bridge
from tests.test_browser_contexts import _create_workspace


@pytest.fixture
def setup(client, monkeypatch):
    ws = _create_workspace(client)
    sent = []

    async def status(_client, _network, agent):
        return {"status": "online"} if agent == "claude-2" else None

    async def run_turn(_client, network, agent, text, sender="x", timeout=0):
        sent.append((agent, text, sender))
        yield {"kind": "step", "text": "Bash › ls"}
        yield {"kind": "done", "text": "pong"}

    monkeypatch.setattr(bridge, "agent_status", status)
    monkeypatch.setattr(bridge, "run_turn", run_turn)
    return ws, sent


def _auth(ws):
    return {"X-Workspace-Token": ws["token"]}


def _events(response):
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def test_agui_streams_a_run_in_the_documented_order(client, setup):
    ws, sent = setup
    body = {"threadId": "t1", "runId": "r1", "messages": [
        {"role": "user", "content": "first"}, {"role": "assistant", "content": "ok"},
        {"role": "user", "content": [{"type": "text", "text": "ping"}]}]}
    r = client.post(f"/v1/muzmesh/agui/claude-2?network={ws['id']}", json=body, headers=_auth(ws))
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    events = _events(r)
    assert [e["type"] for e in events] == [
        "RUN_STARTED", "TOOL_CALL_START", "TOOL_CALL_ARGS", "TOOL_CALL_END",
        "TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END", "RUN_FINISHED"]
    assert events[0]["threadId"] == "t1" and events[0]["runId"] == "r1"
    assert events[5]["delta"] == "pong" and events[1]["toolCallName"] == "Bash"
    assert sent == [("claude-2", "ping", "ag-ui-client")]  # only the last user message goes to the agent


def test_a2a_card_send_and_stream(client, setup):
    ws, sent = setup
    base = f"/v1/muzmesh/a2a/claude-2"
    card = client.get(f"{base}/.well-known/agent-card.json?network={ws['id']}", headers=_auth(ws)).json()
    assert card["name"] == "claude-2" and card["capabilities"]["streaming"] is True
    msg = {"message": {"role": "user", "parts": [{"kind": "text", "text": "ping"}]}}
    task = client.post(f"{base}/message:send?network={ws['id']}", json=msg, headers=_auth(ws)).json()
    assert task["status"]["state"] == "completed" and task["artifacts"][0]["parts"][0]["text"] == "pong"
    states = [(e.get("status") or {}).get("state") for e in _events(
        client.post(f"{base}/message:stream?network={ws['id']}", json=msg, headers=_auth(ws)))]
    assert states == ["submitted", "working", "completed"]


def test_refuses_without_credentials_unknown_agents_and_empty_messages(client, setup):
    ws, _ = setup
    url = f"/v1/muzmesh/agui/claude-2?network={ws['id']}"
    ok = {"messages": [{"role": "user", "content": "hi"}]}
    assert client.post(url, json=ok).status_code == 401
    assert client.post(f"/v1/muzmesh/agui/nobody?network={ws['id']}", json=ok, headers=_auth(ws)).status_code == 404
    assert client.post(f"/v1/muzmesh/agui/bad%20name?network={ws['id']}", json=ok, headers=_auth(ws)).status_code == 400
    assert client.post(url, json={"messages": [{"role": "assistant", "content": "x"}]}, headers=_auth(ws)).status_code == 400
    assert client.post(f"/v1/muzmesh/a2a/claude-2/message:send?network={ws['id']}", json={"message": {"parts": []}}, headers=_auth(ws)).status_code == 400


def test_mcp_lists_and_calls_the_ask_agent_tool(client, setup):
    ws, sent = setup
    url = f"/v1/muzmesh/mcp?network={ws['id']}"
    rpc = lambda payload: client.post(url, json={"jsonrpc": "2.0", **payload}, headers=_auth(ws)).json()
    assert rpc({"id": 1, "method": "initialize", "params": {}})["result"]["serverInfo"]["name"] == "muzmesh-agents"
    assert [t["name"] for t in rpc({"id": 2, "method": "tools/list"})["result"]["tools"]] == ["ask_agent"]
    call = rpc({"id": 3, "method": "tools/call", "params": {"name": "ask_agent", "arguments": {"agent": "claude-2", "message": "ping"}}})
    assert call["result"] == {"isError": False, "content": [{"type": "text", "text": "pong"}]}
    assert sent[-1] == ("claude-2", "ping", "mcp-client")
    missing = rpc({"id": 4, "method": "tools/call", "params": {"name": "ask_agent", "arguments": {"agent": "nobody", "message": "hi"}}})
    assert missing["result"]["isError"] is True
    assert "error" in rpc({"id": 5, "method": "tools/call", "params": {"name": "other", "arguments": {}}})
    assert client.post(url, json={"id": 1, "method": "tools/list"}).status_code == 401
