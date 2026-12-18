# -*- coding: utf-8 -*-
"""
Mini computers: watch and control an agent's small Linux desktop from the app.

Computers are Docker containers made with `muzmesh/computer/mm-computer`, one
JSON file each in MUZMESH_COMPUTERS_DIR. Without that setting these routes list
nothing. Everything goes through `docker exec`; no port is opened.

  GET  /v1/muzmesh/computers?network=...
  GET  /v1/muzmesh/computers/{name}/screenshot?network=...
  POST /v1/muzmesh/computers/{name}/input?network=...
  POST /v1/muzmesh/computers/{name}/power?network=...
"""

import asyncio
import base64
import json
import logging
import os
import re
from pathlib import Path
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.response import ResponseCode, json_response, success_response
from app.routers.network import _resolve_workspace, _verify_workspace_access

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/v1/muzmesh/computers", tags=["Mini computers"])

WIDTH, HEIGHT = 1280, 800
_NAME = re.compile(r"^mm-computer-[a-z0-9-]+$")
_KEY = re.compile(r"^[A-Za-z0-9_+]{1,40}$")


async def run(program: str, *args: str, timeout: float = 20) -> tuple[int, bytes]:
    """Run one command. Arguments are never passed through a shell."""
    try:
        process = await asyncio.create_subprocess_exec(
            program, *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        out, _ = await asyncio.wait_for(process.communicate(), timeout)
    except asyncio.TimeoutError:
        process.kill()
        return 1, b""
    except OSError as e:
        logger.warning("%s is unavailable: %s", os.path.basename(program), type(e).__name__)
        return 1, b""
    return process.returncode, out


async def docker(*args: str, timeout: float = 20) -> tuple[int, bytes]:
    return await run(os.environ.get("MUZMESH_DOCKER", "docker"), *args, timeout=timeout)


def _registry(workspace_id: str) -> dict:
    folder = os.environ.get("MUZMESH_COMPUTERS_DIR", "").strip()
    found = {}
    if not folder:
        return found
    for path in sorted(Path(folder).expanduser().glob("mm-computer-*.json")):
        try:
            entry = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if entry.get("workspace_id") == workspace_id and _NAME.match(entry.get("name") or ""):
            found[entry["name"]] = entry
    return found


def _authorize(db: Session, network: str, token: Optional[str], authorization: Optional[str]):
    """(workspace id, computers in it, error response)."""
    workspace = _resolve_workspace(db, network)
    if not workspace or workspace.status == "deleted":
        return None, None, json_response(ResponseCode.NOT_FOUND, "Network not found")
    if not _verify_workspace_access(workspace, token, authorization):
        return None, None, json_response(ResponseCode.UNAUTHORIZED, "Invalid workspace credentials")
    workspace_id = str(workspace.id)
    db.commit()  # do not hold a connection while docker runs
    return workspace_id, _registry(workspace_id), None


def _missing():
    return json_response(ResponseCode.NOT_FOUND, "Computer not found")


@router.get("")
async def list_computers(network: str = Query(...), db: Session = Depends(get_db),
                         x_workspace_token: Optional[str] = Header(None),
                         authorization: Optional[str] = Header(None)):
    _, computers, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    running: set[str] = set()
    if computers:
        _, out = await docker("ps", "--format", "{{.Names}}")
        running = set(out.decode(errors="replace").split())
    return success_response({"computers": [
        {"name": name, "agent": entry.get("agent"), "running": name in running}
        for name, entry in computers.items()
    ]})


@router.get("/{name}/screenshot")
async def screenshot(name: str, network: str = Query(...), db: Session = Depends(get_db),
                     x_workspace_token: Optional[str] = Header(None),
                     authorization: Optional[str] = Header(None)):
    _, computers, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    if name not in computers:
        return _missing()
    code, image = await docker("exec", name, "desk", "screenshot")
    if code or not image:
        return json_response(ResponseCode.BAD_REQUEST, "The computer is off")
    return success_response({"image": base64.b64encode(image).decode()})


class InputRequest(BaseModel):
    kind: Literal["click", "double", "type", "key", "scroll", "browser"]
    x: float = Field(default=0, ge=0, le=1)
    y: float = Field(default=0, ge=0, le=1)
    text: str = Field(default="", max_length=4000)


def desk_args(body: InputRequest) -> Optional[list[str]]:
    if body.kind in ("click", "double"):
        return [body.kind, str(min(int(body.x * WIDTH), WIDTH - 1)), str(min(int(body.y * HEIGHT), HEIGHT - 1))]
    if body.kind == "key":
        return ["key", body.text] if _KEY.match(body.text) else None
    if body.kind == "scroll":
        return ["scroll", body.text] if body.text in ("up", "down") else None
    if body.kind == "browser":
        return ["browser", body.text] if body.text.startswith(("https://", "http://")) else None
    return ["type", body.text] if body.text else None


@router.post("/{name}/input")
async def send_input(name: str, body: InputRequest, network: str = Query(...), db: Session = Depends(get_db),
                     x_workspace_token: Optional[str] = Header(None),
                     authorization: Optional[str] = Header(None)):
    _, computers, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    if name not in computers:
        return _missing()
    args = desk_args(body)
    if not args:
        return json_response(ResponseCode.BAD_REQUEST, "Unsupported input")
    code, _ = await docker("exec", name, "desk", *args)
    if code:
        return json_response(ResponseCode.BAD_REQUEST, "The computer is off")
    return success_response({"ok": True})


class PowerRequest(BaseModel):
    on: bool


@router.post("/{name}/power")
async def power(name: str, body: PowerRequest, network: str = Query(...), db: Session = Depends(get_db),
                x_workspace_token: Optional[str] = Header(None),
                authorization: Optional[str] = Header(None)):
    _, computers, error = _authorize(db, network, x_workspace_token, authorization)
    if error:
        return error
    if name not in computers:
        return _missing()
    command = ["start", name] if body.on else ["stop", "-t", "5", name]
    code, _ = await docker(*command, timeout=60)
    colima = os.environ.get("MUZMESH_COLIMA", "").strip()
    if code and body.on and colima:  # the Docker VM is off, e.g. after a reboot
        await run(colima, "start", timeout=120)
        code, _ = await docker(*command, timeout=60)
    if code:
        return json_response(ResponseCode.BAD_REQUEST, "Docker is not running on the Mac")
    return success_response({"ok": True})
