# -*- coding: utf-8 -*-
"""
Open protocols in front of the workspace's agents.

AG-UI (agent to app, https://docs.ag-ui.com):
  POST /v1/muzmesh/agui/{agent}?network=...      body: RunAgentInput, reply: SSE of AG-UI events

A2A (agent to agent, https://a2a-protocol.org), HTTP+JSON binding:
  GET  /v1/muzmesh/a2a/{agent}/.well-known/agent-card.json?network=...
  POST /v1/muzmesh/a2a/{agent}/message:send?network=...
  POST /v1/muzmesh/a2a/{agent}/message:stream?network=...

MCP (other apps use the agents as a tool: Claude Desktop, Cursor, ...):
  POST /v1/muzmesh/mcp?network=...               JSON-RPC: initialize, tools/list, tools/call(ask_agent)

Both need the same credentials as the rest of the API (workspace token or a
signed-in person). They add no new permission: a caller can talk to an agent
only as it already could by posting a message. Only the last user message is
sent; the agent keeps its own conversation memory.
"""

import json
import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.muzmesh.agui import bridge
from app.response import ResponseCode, json_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

router = APIRouter(tags=["Open protocols"])
SSE = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def _check(db: Session, network: str, token: Optional[str], authorization: Optional[str], agent: str):
    if not bridge.valid_agent(agent):
        return None, json_response(ResponseCode.BAD_REQUEST, "Invalid agent name")
    workspace = _resolve_workspace(db, network)
    if not workspace or workspace.status == "deleted":
        return None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(workspace, token, authorization):
        return None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    workspace_id = str(workspace.id)
    db.commit()
    return workspace_id, None


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


def _text_of(content: Any) -> str:
    """A message's content is a string, or a list of typed parts."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(str(p.get("text") or "") for p in content if isinstance(p, dict) and p.get("type", "text") == "text")
    return ""


# ---- AG-UI ---------------------------------------------------------------

class RunAgentInput(BaseModel):
    model_config = {"extra": "allow"}
    threadId: Optional[str] = None
    runId: Optional[str] = None
    messages: list[dict] = []


@router.post("/v1/muzmesh/agui/{agent}")
async def agui_run(agent: str, body: RunAgentInput, request: Request, network: str = Query(...),
                   db: Session = Depends(get_db), x_workspace_token: Optional[str] = Header(None),
                   authorization: Optional[str] = Header(None)):
    workspace_id, error = _check(db, network, x_workspace_token, authorization, agent)
    if error:
        return error
    text = next((_text_of(m.get("content")) for m in reversed(body.messages) if m.get("role") == "user"), "").strip()
    if not text:
        return json_response(ResponseCode.BAD_REQUEST, "No user message to send")
    client = bridge.client_for(request.app, bridge.caller_headers(request))
    if await bridge.agent_status(client, workspace_id, agent) is None:
        await client.aclose()
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    thread_id, run_id = body.threadId or str(uuid.uuid4()), body.runId or str(uuid.uuid4())

    async def stream():
        message_id = str(uuid.uuid4())
        try:
            yield _sse({"type": "RUN_STARTED", "threadId": thread_id, "runId": run_id})
            async for step in bridge.run_turn(client, workspace_id, agent, text, sender="ag-ui-client"):
                if step["kind"] == "step":
                    call_id = str(uuid.uuid4())
                    name, _, detail = step["text"].partition("›")
                    yield _sse({"type": "TOOL_CALL_START", "toolCallId": call_id, "toolCallName": (name.strip() or "step")[:80]})
                    yield _sse({"type": "TOOL_CALL_ARGS", "toolCallId": call_id, "delta": json.dumps({"detail": detail.strip()[:500]})})
                    yield _sse({"type": "TOOL_CALL_END", "toolCallId": call_id})
                elif step["kind"] == "done":
                    yield _sse({"type": "TEXT_MESSAGE_START", "messageId": message_id, "role": "assistant"})
                    yield _sse({"type": "TEXT_MESSAGE_CONTENT", "messageId": message_id, "delta": step["text"]})
                    yield _sse({"type": "TEXT_MESSAGE_END", "messageId": message_id})
                    yield _sse({"type": "RUN_FINISHED", "threadId": thread_id, "runId": run_id})
                else:
                    yield _sse({"type": "RUN_ERROR", "message": step["text"]})
        finally:
            await client.aclose()

    return StreamingResponse(stream(), media_type="text/event-stream", headers=SSE)


# ---- A2A -----------------------------------------------------------------

def _a2a_text(body: dict) -> str:
    message = body.get("message") or {}
    parts = message.get("parts") or []
    return "\n".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()


def _task(task_id: str, context_id: str, state: str, text: str = "") -> dict:
    task = {"kind": "task", "id": task_id, "contextId": context_id, "status": {"state": state}}
    if text:
        message = {"kind": "message", "role": "agent", "messageId": str(uuid.uuid4()), "parts": [{"kind": "text", "text": text}]}
        task["status"]["message"] = message
        if state == "completed":
            task["artifacts"] = [{"artifactId": str(uuid.uuid4()), "name": "answer", "parts": [{"kind": "text", "text": text}]}]
    return task


@router.get("/v1/muzmesh/a2a/{agent}/.well-known/agent-card.json")
async def a2a_card(agent: str, request: Request, network: str = Query(...), db: Session = Depends(get_db),
                   x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    workspace_id, error = _check(db, network, x_workspace_token, authorization, agent)
    if error:
        return error
    client = bridge.client_for(request.app, bridge.caller_headers(request))
    try:
        status = await bridge.agent_status(client, workspace_id, agent)
    finally:
        await client.aclose()
    if status is None:
        return json_response(ResponseCode.NOT_FOUND, "Agent not found")
    base = str(request.base_url).rstrip("/") + f"/v1/muzmesh/a2a/{agent}"
    return {
        "name": agent, "description": f"{agent}, an agent in a Muzmesh workspace.",
        "url": base, "version": "1.0", "protocolVersion": "0.3.0", "preferredTransport": "HTTP+JSON",
        "capabilities": {"streaming": True, "pushNotifications": False},
        "defaultInputModes": ["text/plain"], "defaultOutputModes": ["text/plain"],
        "securitySchemes": {"workspaceToken": {"type": "apiKey", "in": "header", "name": "X-Workspace-Token"}},
        "security": [{"workspaceToken": []}],
        "skills": [{"id": "chat", "name": "Chat", "description": "Ask the agent to do a task and answer.", "tags": ["chat"]}],
    }


async def _a2a_prepare(agent, body, request, network, db, token, authorization):
    workspace_id, error = _check(db, network, token, authorization, agent)
    if error:
        return None, None, None, error
    text = _a2a_text(body)
    if not text:
        return None, None, None, json_response(ResponseCode.BAD_REQUEST, "The message has no text part")
    client = bridge.client_for(request.app, bridge.caller_headers(request))
    if await bridge.agent_status(client, workspace_id, agent) is None:
        await client.aclose()
        return None, None, None, json_response(ResponseCode.NOT_FOUND, "Agent not found")
    return workspace_id, text, client, None


@router.post("/v1/muzmesh/a2a/{agent}/message:send")
async def a2a_send(agent: str, body: dict, request: Request, network: str = Query(...), db: Session = Depends(get_db),
                   x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    workspace_id, text, client, error = await _a2a_prepare(agent, body, request, network, db, x_workspace_token, authorization)
    if error:
        return error
    task_id = str(uuid.uuid4())
    context_id = (body.get("message") or {}).get("contextId") or str(uuid.uuid4())
    try:
        async for step in bridge.run_turn(client, workspace_id, agent, text, sender="a2a-client"):
            if step["kind"] == "done":
                return _task(task_id, context_id, "completed", step["text"])
            if step["kind"] == "error":
                return _task(task_id, context_id, "failed", step["text"])
    finally:
        await client.aclose()
    return _task(task_id, context_id, "failed", "No answer")


@router.post("/v1/muzmesh/a2a/{agent}/message:stream")
async def a2a_stream(agent: str, body: dict, request: Request, network: str = Query(...), db: Session = Depends(get_db),
                     x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    workspace_id, text, client, error = await _a2a_prepare(agent, body, request, network, db, x_workspace_token, authorization)
    if error:
        return error
    task_id = str(uuid.uuid4())
    context_id = (body.get("message") or {}).get("contextId") or str(uuid.uuid4())

    async def stream():
        try:
            yield _sse(_task(task_id, context_id, "submitted"))
            async for step in bridge.run_turn(client, workspace_id, agent, text, sender="a2a-client"):
                if step["kind"] == "step":
                    yield _sse({"kind": "status-update", "taskId": task_id, "contextId": context_id, "final": False,
                                "status": {"state": "working", "message": {"kind": "message", "role": "agent", "messageId": str(uuid.uuid4()),
                                                                           "parts": [{"kind": "text", "text": step["text"]}]}}})
                else:
                    state = "completed" if step["kind"] == "done" else "failed"
                    yield _sse(_task(task_id, context_id, state, step["text"]))
        finally:
            await client.aclose()

    return StreamingResponse(stream(), media_type="text/event-stream", headers=SSE)


# ---- MCP (the other direction: other apps use our agents as a tool) --------

MCP_TOOLS = [{
    "name": "ask_agent",
    "description": "Send a message to an agent in this Muzmesh workspace and return its answer. It can take minutes for a big task.",
    "inputSchema": {"type": "object", "required": ["agent", "message"], "properties": {
        "agent": {"type": "string", "description": "The agent's name, e.g. claude-2"},
        "message": {"type": "string", "description": "What to ask or do"}}},
}]


def _rpc(id_: Any, result: Optional[dict] = None, error: Optional[tuple[int, str]] = None) -> dict:
    reply: dict = {"jsonrpc": "2.0", "id": id_}
    if error:
        reply["error"] = {"code": error[0], "message": error[1]}
    else:
        reply["result"] = result
    return reply


@router.post("/v1/muzmesh/mcp")
async def mcp_endpoint(body: dict, request: Request, network: str = Query(...), db: Session = Depends(get_db),
                       x_workspace_token: Optional[str] = Header(None), authorization: Optional[str] = Header(None)):
    """MCP over streamable HTTP, JSON replies only: initialize, tools/list, tools/call."""
    workspace_id, error = _check(db, network, x_workspace_token, authorization, "mcp")
    if error:
        return error
    method, id_, params = body.get("method"), body.get("id"), body.get("params") or {}
    if method == "initialize":
        return _rpc(id_, {"protocolVersion": params.get("protocolVersion") or "2025-03-26",
                          "capabilities": {"tools": {}}, "serverInfo": {"name": "muzmesh-agents", "version": "1.0"}})
    if method == "tools/list":
        return _rpc(id_, {"tools": MCP_TOOLS})
    if method == "tools/call":
        args = params.get("arguments") or {}
        agent, message = str(args.get("agent") or ""), str(args.get("message") or "").strip()
        if params.get("name") != "ask_agent" or not bridge.valid_agent(agent) or not message:
            return _rpc(id_, error=(-32602, "ask_agent needs an agent name and a message"))
        client = bridge.client_for(request.app, bridge.caller_headers(request))
        try:
            if await bridge.agent_status(client, workspace_id, agent) is None:
                return _rpc(id_, {"isError": True, "content": [{"type": "text", "text": f"There is no agent named {agent} in this workspace"}]})
            last = {"kind": "error", "text": "No answer"}
            async for step in bridge.run_turn(client, workspace_id, agent, message, sender="mcp-client"):
                if step["kind"] != "step":
                    last = step
        finally:
            await client.aclose()
        return _rpc(id_, {"isError": last["kind"] == "error", "content": [{"type": "text", "text": last["text"]}]})
    if id_ is None:  # a notification such as notifications/initialized needs no reply
        return {"ok": True}
    return _rpc(id_, error=(-32601, f"Unknown method {method}"))
