# -*- coding: utf-8 -*-
from datetime import datetime, timedelta, timezone

from app.models import NodePairingCode


def _code(db, workspace, **kw):
    db.add(NodePairingCode(code=kw.get("code", "ABCD2345"), workspace_id=workspace["id"], created_by="a@b.c",
                           expires_at=datetime.now(timezone.utc) + timedelta(minutes=kw.get("mins", 30)),
                           redeemed_at=kw.get("redeemed")))
    db.commit()


def test_script_carries_code_and_token(client, workspace, db, monkeypatch):
    monkeypatch.setenv("MUZMESH_CF_ACCESS_CLIENT_ID", "id123.access")
    monkeypatch.setenv("MUZMESH_CF_ACCESS_CLIENT_SECRET", "sek-ret")
    monkeypatch.setenv("MUZMESH_PUBLIC_URL", "https://ai.example.com/")
    _code(db, workspace)
    r = client.get("/v1/muzmesh/connect/script", params={"code": "ABCD-2345", "os": "windows"})
    assert r.status_code == 200
    assert "agn device connect ABCD2345 --endpoint $url" in r.text
    assert "https://ai.example.com" in r.text and "id123.access" in r.text
    assert "attachment" in r.headers["content-disposition"]
    m = client.get("/v1/muzmesh/connect/script", params={"code": "ABCD2345", "os": "mac"})
    import io, zipfile
    z = zipfile.ZipFile(io.BytesIO(m.content))
    assert z.read("muzmesh-connect.command").startswith(b"#!/bin/bash")
    assert (z.getinfo("muzmesh-connect.command").external_attr >> 16) & 0o111


def test_dead_codes_get_nothing(client, workspace, db):
    _code(db, workspace, code="USED2345", redeemed=datetime.now(timezone.utc))
    _code(db, workspace, code="OLD22345", mins=-5)
    for c in ("USED2345", "OLD22345", "NOPE2345"):
        assert client.get("/v1/muzmesh/connect/script", params={"code": c}).status_code == 410
        assert client.get("/v1/muzmesh/connect/connector.tgz", params={"code": c}).status_code == 403


def test_tgz_served_for_live_code(client, workspace, db, monkeypatch, tmp_path):
    f = tmp_path / "c.tgz"; f.write_bytes(b"x")
    monkeypatch.setenv("MUZMESH_CONNECTOR_TGZ", str(f))
    _code(db, workspace)
    assert client.get("/v1/muzmesh/connect/connector.tgz", params={"code": "ABCD2345"}).content == b"x"
