# -*- coding: utf-8 -*-
"""GET /v1/muzmesh/about: which Muzmesh build and extensions this server runs.

Public and unauthenticated, like /v1/app/version: it returns only extension
ids and the upstream base commit, both of which are public in the repo.
"""

import os

from fastapi import APIRouter

from app.response import success_response

router = APIRouter(prefix="/v1/muzmesh", tags=["Muzmesh"])

# Upstream openagents-org/openagents develop commit this build is based on.
# Update it with each upstream merge (muzmesh/UPSTREAM.md).
UPSTREAM_BASE = "e1e50d0a9"


@router.get("/about")
async def about():
    from app.muzmesh import extension_ids

    return success_response({
        "edition": "muzmesh",
        "upstream_base": UPSTREAM_BASE,
        "build": os.environ.get("MUZMESH_BUILD") or None,
        "extensions": extension_ids(),
    })
