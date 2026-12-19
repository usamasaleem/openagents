# -*- coding: utf-8 -*-
"""One-click "connect this computer" for teammates.

The Devices page mints a pairing code, then sends the browser to
``GET /v1/muzmesh/connect/script?code=..&os=windows|mac``. The reply is a small
script with the code, the server address and (if configured) the Cloudflare
Access service token already inside, so the person pastes nothing. The script
downloads the connector from ``GET /v1/muzmesh/connect/connector.tgz`` and pairs.

Both routes require a live (unused, unexpired) pairing code, which only a
signed-in member can mint. The service token never leaves the server otherwise.
Server env: MUZMESH_CF_ACCESS_CLIENT_ID / _SECRET (one shared token for team
computers), MUZMESH_PUBLIC_URL, MUZMESH_CONNECTOR_TGZ (default
~/MuzMesh/connector-dist/connector.tgz).
"""

import os
import re
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, Response
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import NodePairingCode, Workspace

router = APIRouter(prefix="/v1/muzmesh/connect", tags=["Muzmesh"])


def _live_code(db: Session, code: str):
    from app.routers.nodes import _aware, normalize_pairing_code
    pc = db.execute(select(NodePairingCode).where(NodePairingCode.code == normalize_pairing_code(code))).scalar_one_or_none()
    if not pc or pc.redeemed_at is not None or _aware(pc.expires_at) < datetime.now(timezone.utc):
        return None
    return pc


def _public_url() -> str:
    return (os.environ.get("MUZMESH_PUBLIC_URL") or "https://ai.muzmeshcreative.com").rstrip("/")


def tgz_path() -> Path:
    return Path(os.environ.get("MUZMESH_CONNECTOR_TGZ") or Path.home() / "MuzMesh" / "connector-dist" / "connector.tgz")


def _q(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.:/@-]", "", s or "")


def build_script(os_name: str, *, code: str, slug: str, url: str, cf_id: str, cf_secret: str) -> tuple[str, str, str]:
    host = re.sub(r"^https?://", "", url).split("/")[0]
    if os_name == "windows":
        body = f'''# Muzmesh: connects this PC to your workspace. Keep this window open while it runs.
$ErrorActionPreference = 'Stop'
$url = '{url}'
$h = @{{}}
if ('{cf_id}') {{ $h = @{{ 'CF-Access-Client-Id' = '{cf_id}'; 'CF-Access-Client-Secret' = '{cf_secret}' }} }}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {{ Write-Host 'Install Node.js 20+ first: https://nodejs.org (then run this again)' -ForegroundColor Yellow; Read-Host 'Press Enter'; exit 1 }}
Write-Host 'Downloading the connector...' -ForegroundColor Cyan
$tgz = Join-Path $env:TEMP 'muzmesh-connector.tgz'
Invoke-WebRequest "$url/v1/muzmesh/connect/connector.tgz?code={code}" -Headers $h -OutFile $tgz
npm uninstall -g '@openagents-org/agent-launcher' '@openagents-org/agent-connector' 2>$null | Out-Null
npm install -g $tgz
if ($LASTEXITCODE -ne 0) {{ throw 'npm install failed' }}
if ('{cf_id}') {{
  $env:MUZMESH_CF_ACCESS_HOST = '{host}'
  $env:MUZMESH_CF_ACCESS_CLIENT_ID = '{cf_id}'
  $env:MUZMESH_CF_ACCESS_CLIENT_SECRET = '{cf_secret}'
  $root = Join-Path (npm root -g).Trim() '@openagents-org\\agent-launcher'
  $env:NODE_OPTIONS = "--require `"$root\\src\\muzmesh\\access\\cf-headers-preload.js`""
}}
Write-Host 'Connecting this PC...' -ForegroundColor Cyan
agn device connect {code} --endpoint $url
if ($LASTEXITCODE -ne 0) {{ throw 'Pairing failed. Send the message above to Usama.' }}
$agent = if (Get-Command claude -ErrorAction SilentlyContinue) {{ 'claude' }} elseif (Get-Command codex -ErrorAction SilentlyContinue) {{ 'codex' }} else {{ 'claude' }}
Write-Host "Starting your $agent agent. Keep this window open." -ForegroundColor Green
agn connect $agent --workspace {slug}
'''
        return body, "muzmesh-connect.ps1", "text/plain"
    body = f'''#!/bin/bash
# Muzmesh: connects this Mac to your workspace. Keep this window open while it runs.
set -e
URL='{url}'
H=()
if [ -n '{cf_id}' ]; then H=(-H 'CF-Access-Client-Id: {cf_id}' -H 'CF-Access-Client-Secret: {cf_secret}'); fi
command -v node >/dev/null || {{ echo 'Install Node.js 20+ first: https://nodejs.org'; exit 1; }}
curl -fsSL "${{H[@]}}" "$URL/v1/muzmesh/connect/connector.tgz?code={code}" -o /tmp/muzmesh-connector.tgz
npm uninstall -g @openagents-org/agent-launcher @openagents-org/agent-connector >/dev/null 2>&1 || true
npm install -g /tmp/muzmesh-connector.tgz
if [ -n '{cf_id}' ]; then
  export MUZMESH_CF_ACCESS_HOST='{host}' MUZMESH_CF_ACCESS_CLIENT_ID='{cf_id}' MUZMESH_CF_ACCESS_CLIENT_SECRET='{cf_secret}'
  export NODE_OPTIONS="--require $(npm root -g)/@openagents-org/agent-launcher/src/muzmesh/access/cf-headers-preload.js"
fi
agn device connect {code} --endpoint "$URL"
AGENT=claude; command -v claude >/dev/null || {{ command -v codex >/dev/null && AGENT=codex; }}
echo "Starting your $AGENT agent. Keep this window open."
agn connect $AGENT --workspace {slug}
'''
    return body, "muzmesh-connect.command", "text/x-shellscript"


@router.get("/script")
def connect_script(code: str, os: str = "windows", db: Session = Depends(get_db)):
    pc = _live_code(db, code)
    if not pc:
        return Response("This code expired or was already used. Make a new one.", status_code=410, media_type="text/plain")
    ws = db.execute(select(Workspace).where(Workspace.id == pc.workspace_id)).scalar_one()
    from app.routers.nodes import normalize_pairing_code
    body, filename, mime = build_script(
        "mac" if os == "mac" else "windows",
        code=normalize_pairing_code(code), slug=_q(getattr(ws, "slug", None) or ws.id), url=_public_url(),
        cf_id=_q(__import__("os").environ.get("MUZMESH_CF_ACCESS_CLIENT_ID", "")),
        cf_secret=_q(__import__("os").environ.get("MUZMESH_CF_ACCESS_CLIENT_SECRET", "")),
    )
    if filename.endswith(".command"):
        # A plain download has no "run" permission on macOS, so ship it zipped
        # with the permission set: unzip, double-click, done.
        import io, zipfile
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            info = zipfile.ZipInfo(filename)
            info.external_attr = (0o100755 << 16)
            z.writestr(info, body)
        return Response(buf.getvalue(), media_type="application/zip",
                        headers={"Content-Disposition": 'attachment; filename="muzmesh-connect-mac.zip"', "Cache-Control": "no-store"})
    return Response(body, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"})


@router.get("/connector.tgz")
def connector_tgz(code: str, db: Session = Depends(get_db)):
    if not _live_code(db, code):
        return Response("Not allowed", status_code=403, media_type="text/plain")
    p = tgz_path()
    if not p.is_file():
        return Response("Connector package is not on the server yet.", status_code=404, media_type="text/plain")
    return FileResponse(str(p), media_type="application/gzip", filename="connector.tgz")
