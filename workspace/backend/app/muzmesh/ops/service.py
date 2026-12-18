"""Request correlation, structured access logs, error capture, metrics and retention."""
from __future__ import annotations

import contextvars
import hashlib
import json
import logging
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

log = logging.getLogger("muzmesh.ops")
access_log = logging.getLogger("muzmesh.access")

request_id: contextvars.ContextVar[str] = contextvars.ContextVar("muzmesh_request_id", default="-")
MESSAGE_TYPES = ("workspace.message.posted", "workspace.message.recalled")
MIN_DAYS = 30
_RID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")
_UUID_SEG = re.compile(r"/[0-9a-f]{8}-[0-9a-f-]{27,}|/\d+(?=/|$)")


def enabled() -> bool:
    return os.environ.get("MUZMESH_OPS", "1").strip().lower() not in ("0", "false", "off", "no")


def now() -> datetime:
    return datetime.now(timezone.utc)


class _RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id.get()
        return True


def install_log_filter() -> None:
    """Every log line can carry %(request_id)s; handlers keep their format."""
    root = logging.getLogger()
    if not any(isinstance(f, _RequestIdFilter) for h in root.handlers for f in h.filters):
        for h in root.handlers:
            h.addFilter(_RequestIdFilter())


def fingerprint(source: str, kind: str, message: str, path: Optional[str]) -> str:
    # Numbers and ids vary between occurrences of the same bug; drop them.
    norm = re.sub(r"\d+", "#", message or "")[:300]
    p = _UUID_SEG.sub("/:id", path or "")
    return hashlib.sha256(f"{source}|{kind}|{norm}|{p}".encode()).hexdigest()[:32]


def record_error(db: Session, *, source: str, kind: str, message: str, stack: Optional[str] = None,
                 path: Optional[str] = None, workspace_id: Optional[str] = None, rid: Optional[str] = None) -> None:
    from app.muzmesh.ops.models import ErrorReport
    path = (path or "").split("?")[0][:300] or None
    message = (message or "")[:2000]
    fp = fingerprint(source, kind, message, path)
    row = db.execute(select(ErrorReport).where(ErrorReport.fingerprint == fp)).scalar_one_or_none()
    if row:
        row.count = (row.count or 0) + 1
        row.last_at = now()
        row.request_id = rid
    else:
        db.add(ErrorReport(id=uuid.uuid4().hex, workspace_id=workspace_id, fingerprint=fp, source=source,
                           kind=kind[:120], message=message, stack=(stack or "")[:8000] or None, path=path,
                           request_id=rid, count=1, first_at=now(), last_at=now()))
    db.commit()


def _save_server_error(exc: BaseException, path: str, rid: str) -> None:
    import traceback
    from app.database import SessionLocal
    db = SessionLocal()
    try:
        record_error(db, source="server", kind=type(exc).__name__, message=str(exc),
                     stack="".join(traceback.format_exception(type(exc), exc, exc.__traceback__))[-8000:],
                     path=path, rid=rid)
    except Exception:  # never let reporting break a request
        log.exception("could not store error report")
    finally:
        db.close()


class OpsMiddleware:
    """Pure ASGI: request id in and out, one JSON access line, unhandled errors stored."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not enabled():
            return await self.app(scope, receive, send)
        incoming = dict(scope.get("headers") or []).get(b"x-request-id", b"").decode("latin-1")
        rid = incoming if _RID.match(incoming) else uuid.uuid4().hex[:16]
        token = request_id.set(rid)
        started = time.perf_counter()
        status = {"code": 500}

        async def _send(message):
            if message["type"] == "http.response.start":
                status["code"] = message["status"]
                message.setdefault("headers", [])
                message["headers"] = list(message["headers"]) + [(b"x-request-id", rid.encode())]
            await send(message)

        path = scope.get("path", "")
        try:
            await self.app(scope, receive, _send)
        except Exception as exc:
            import asyncio
            await asyncio.to_thread(_save_server_error, exc, path, rid)
            raise
        finally:
            ms = round((time.perf_counter() - started) * 1000, 1)
            if not path.startswith(("/_next", "/health")):
                access_log.info(json.dumps({"rid": rid, "method": scope.get("method"), "path": path,
                                            "status": status["code"], "ms": ms}))
            request_id.reset(token)


# ── metrics ────────────────────────────────────────────────────────────
def metrics(db: Session, workspace_id: str, days: int) -> dict:
    from app.models import EventRecord
    from app.muzmesh.employees.models import RoutineSkip
    from app.muzmesh.ops.models import ErrorReport
    since = now() - timedelta(days=days)
    since_ms = int(since.timestamp() * 1000)
    day = lambda ms: datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%d")
    out: dict[str, dict] = {}

    def bump(d: str, key: str, n: int = 1):
        out.setdefault(d, {"people": 0, "agents": 0, "runs": 0, "skips": 0})[key] += n

    rows = db.execute(select(EventRecord.timestamp, EventRecord.source, EventRecord.type).where(
        EventRecord.network_id == workspace_id, EventRecord.timestamp >= since_ms,
        EventRecord.type == "workspace.message.posted")).all()
    for ts, src, _ in rows:
        if src == "system:routine":
            bump(day(ts), "runs")
        elif (src or "").startswith("human:"):
            bump(day(ts), "people")
        elif (src or "").startswith("openagents:"):
            bump(day(ts), "agents")
    for (created,) in db.execute(select(RoutineSkip.created_at).where(
            RoutineSkip.workspace_id == workspace_id, RoutineSkip.created_at >= since)).all():
        bump(created.astimezone(timezone.utc).strftime("%Y-%m-%d"), "skips")
    errors = db.execute(select(func.coalesce(func.sum(ErrorReport.count), 0)).where(
        ErrorReport.workspace_id == workspace_id, ErrorReport.last_at >= since)).scalar() or 0
    series = [{"day": d, **v} for d, v in sorted(out.items())]
    totals = {k: sum(s[k] for s in series) for k in ("people", "agents", "runs", "skips")}
    return {"days": days, "series": series, "totals": {**totals, "errors": int(errors)}}


# ── retention ──────────────────────────────────────────────────────────
def _cutoff_ms(days: int) -> int:
    return int((now() - timedelta(days=days)).timestamp() * 1000)


def count_expired(db: Session, workspace_id: str, days: int) -> int:
    from app.models import EventRecord
    return db.execute(select(func.count()).select_from(EventRecord).where(
        EventRecord.network_id == workspace_id, EventRecord.type.in_(MESSAGE_TYPES),
        EventRecord.timestamp < _cutoff_ms(days))).scalar() or 0


def apply_retention(db: Session, workspace_id: str, days: int, batch: int = 1000) -> int:
    """Delete chat messages older than `days`, in batches. Files, artifacts and threads stay."""
    from app.models import EventRecord
    days = max(int(days), MIN_DAYS)
    total = 0
    while True:
        ids = [r for (r,) in db.execute(select(EventRecord.id).where(
            EventRecord.network_id == workspace_id, EventRecord.type.in_(MESSAGE_TYPES),
            EventRecord.timestamp < _cutoff_ms(days)).limit(batch)).all()]
        if not ids:
            break
        db.execute(delete(EventRecord).where(EventRecord.id.in_(ids)))
        db.commit()
        total += len(ids)
    return total


def sweep_all() -> int:
    from app.database import SessionLocal
    from app.muzmesh.ops.models import RetentionPolicy
    db = SessionLocal()
    total = 0
    try:
        for p in db.execute(select(RetentionPolicy).where(RetentionPolicy.message_days.isnot(None))).scalars().all():
            n = apply_retention(db, p.workspace_id, p.message_days)
            p.last_run_at, p.last_deleted = now(), n
            db.commit()
            total += n
            if n:
                log.info("retention: deleted %d messages older than %d days in %s", n, p.message_days, p.workspace_id)
    finally:
        db.close()
    return total


async def retention_loop(interval_s: int = 6 * 3600) -> None:
    import asyncio
    while True:
        await asyncio.sleep(60)
        if enabled():
            try:
                await asyncio.to_thread(sweep_all)
            except Exception:
                log.exception("retention sweep failed")
        await asyncio.sleep(interval_s)
