# -*- coding: utf-8 -*-
"""Muzmesh extensions: the single place custom backend code attaches.

Two hooks in upstream files, both one line:
- ``app/main.py`` calls ``register(app)`` just before the static route index.
- ``app/models.py`` imports ``app.muzmesh.models`` at its end, so extension
  tables join ``Base.metadata`` (create_all, alembic, schema tests).

Add an extension: put it in ``app/muzmesh/<name>/``, list its router below and
its models in ``app/muzmesh/models.py``. See ``muzmesh/ARCHITECTURE.md``.
Routers are imported lazily so importing models never pulls in routers.
"""

from importlib import import_module

from fastapi import FastAPI

# (extension id, "module:attribute" of its APIRouter)
ROUTERS: list[tuple[str, str]] = [
    ("about", "app.muzmesh.about:router"),
    ("usage", "app.muzmesh.usage.router:router"),
    ("access", "app.muzmesh.access.router:router"),
    ("commands", "app.muzmesh.commands.router:router"),
    ("execution", "app.muzmesh.execution.router:router"),
    ("team", "app.muzmesh.team.router:router"),
    ("business", "app.muzmesh.business.router:router"),
    ("collab", "app.muzmesh.collab.router:router"),
    ("artifacts", "app.muzmesh.artifacts.router:router"),
    ("computer", "app.muzmesh.computer.router:router"),
    ("employees", "app.muzmesh.employees.router:router"),
    ("lessons", "app.muzmesh.lessons.router:router"),
    ("jobs", "app.muzmesh.jobs.router:router"),
    ("websites", "app.muzmesh.websites.router:router"),
    ("brain", "app.muzmesh.brain.router:router"),
    ("briefing", "app.muzmesh.briefing.router:router"),
    ("accounts", "app.muzmesh.accounts.router:router"),
    ("agui", "app.muzmesh.agui.router:router"),
    ("ops", "app.muzmesh.ops.router:router"),
    ("org", "app.muzmesh.chain.router:router"),
    ("connect", "app.muzmesh.connect.router:router"),
]


def extension_ids() -> list[str]:
    return [name for name, _ in ROUTERS]


def _load(target: str):
    module, attr = target.split(":")
    return getattr(import_module(module), attr)


def register(app: FastAPI) -> None:
    seen: set[str] = set()
    for name, target in ROUTERS:
        if name in seen:
            raise RuntimeError(f"duplicate Muzmesh extension id: {name}")
        seen.add(name)
        app.include_router(_load(target))
    # Request ids, JSON access lines and error capture (app/muzmesh/ops).
    from app.muzmesh.ops.service import OpsMiddleware, install_log_filter
    app.add_middleware(OpsMiddleware)
    install_log_filter()
