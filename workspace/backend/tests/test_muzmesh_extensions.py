# -*- coding: utf-8 -*-
"""Muzmesh extension registry: routes attach through app/muzmesh only."""

import pytest
from fastapi import FastAPI

import app.muzmesh as muzmesh


def test_about_lists_extensions_without_auth(client):
    res = client.get("/v1/muzmesh/about")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["edition"] == "muzmesh"
    assert "about" in data["extensions"]
    assert data["upstream_base"]


def test_unknown_muzmesh_path_is_404_not_shadowed(client):
    # The static route index is installed after register(); a typo must 404, not 500.
    assert client.get("/v1/muzmesh/nope").status_code == 404


def test_duplicate_extension_ids_are_rejected(monkeypatch):
    monkeypatch.setattr(muzmesh, "ROUTERS", [("x", "app.muzmesh.about:router"), ("x", "app.muzmesh.about:router")])
    with pytest.raises(RuntimeError, match="duplicate"):
        muzmesh.register(FastAPI())
