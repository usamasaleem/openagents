# -*- coding: utf-8 -*-
"""Muzmesh extensions: the single place custom backend routes attach.

``app/main.py`` calls ``register(app)`` once, just before the static route
index is installed. Add an extension by writing its module here and listing
its router in ``ROUTERS``. Nothing else in upstream files needs to change.
See ``muzmesh/ARCHITECTURE.md``.
"""

from fastapi import APIRouter, FastAPI

from app.muzmesh import about

ROUTERS: list[tuple[str, APIRouter]] = [
    ("about", about.router),
]


def extension_ids() -> list[str]:
    return [name for name, _ in ROUTERS]


def register(app: FastAPI) -> None:
    seen: set[str] = set()
    for name, router in ROUTERS:
        if name in seen:
            raise RuntimeError(f"duplicate Muzmesh extension id: {name}")
        seen.add(name)
        app.include_router(router)
