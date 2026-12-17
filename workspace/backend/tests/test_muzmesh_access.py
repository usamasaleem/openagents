# -*- coding: utf-8 -*-
"""Cloudflare Access sign-in: only a correctly signed, correctly scoped token yields a session."""
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app.config import config
from app.firebase_auth import verify_workspace_session
from app.muzmesh.access import cloudflare

TEAM = "muzmesh-test.cloudflareaccess.com"
AUD = "aud-tag-for-this-app"


@pytest.fixture(scope="module")
def keys():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048), rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def access(monkeypatch, keys):
    monkeypatch.setenv("MUZMESH_CF_ACCESS_TEAM_DOMAIN", TEAM)
    monkeypatch.setenv("MUZMESH_CF_ACCESS_AUD", AUD)
    monkeypatch.delenv("MUZMESH_ALLOWED_EMAILS", raising=False)
    monkeypatch.setattr(config, "WORKSPACE_SESSION_SECRET", "test-secret-test-secret-test-secret-1234")
    monkeypatch.setattr(cloudflare, "_signing_key", lambda token: keys[0].public_key())


def make(key, **over):
    claims = {"email": "Person@Example.test", "aud": [AUD], "iss": f"https://{TEAM}", "exp": int(time.time()) + 300, **over}
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm="RS256", headers={"kid": "k1"})


def post(client, token):
    return client.post("/v1/muzmesh/auth/cloudflare", headers={"Cf-Access-Jwt-Assertion": token} if token else {})


def test_off_by_default(client):
    assert client.get("/v1/muzmesh/auth/cloudflare/status").json()["data"]["enabled"] is False
    assert post(client, "x").status_code == 404


def test_valid_login_becomes_a_workspace_session(client, access, keys):
    assert client.get("/v1/muzmesh/auth/cloudflare/status").json()["data"]["enabled"] is True
    res = post(client, make(keys[0]))
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["email"] == "person@example.test"
    claims = verify_workspace_session(data["session_token"])
    assert claims["email"] == "person@example.test" and claims["email_verified"] is True
    # The session works as a bearer for the normal API (same identity path as any signed-in person).
    me = client.get("/v1/workspaces", headers={"Authorization": f"Bearer {data['session_token']}"})
    assert me.status_code != 401


@pytest.mark.parametrize("what", ["wrong_key", "wrong_aud", "wrong_iss", "expired", "no_email", "missing"])
def test_bad_tokens_are_refused(client, access, keys, what):
    token = {
        "wrong_key": lambda: make(keys[1]),
        "wrong_aud": lambda: make(keys[0], aud=["someone-elses-app"]),
        "wrong_iss": lambda: make(keys[0], iss="https://evil.cloudflareaccess.com"),
        "expired": lambda: make(keys[0], exp=int(time.time()) - 5),
        "no_email": lambda: make(keys[0], email=None),
        "missing": lambda: "",
    }[what]()
    assert post(client, token).status_code == 401


def test_second_lock_allowed_emails(client, access, keys, monkeypatch):
    monkeypatch.setenv("MUZMESH_ALLOWED_EMAILS", "friend@example.test")
    assert post(client, make(keys[0])).status_code == 401
    assert post(client, make(keys[0], email="friend@example.test")).status_code == 200


def test_cookie_token_is_accepted_too(client, access, keys):
    client.cookies.set("CF_Authorization", make(keys[0]))
    assert client.post("/v1/muzmesh/auth/cloudflare").status_code == 200
    client.cookies.clear()
