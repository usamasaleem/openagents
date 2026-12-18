"""Muzmesh: a failed address gets a 'did you mean' hint."""
import asyncio
import pytest
from app.muzmesh import site_suggest as s


def test_candidates_split_and_join_names(monkeypatch):
    monkeypatch.setattr(s, "_words", lambda: frozenset({"land", "book", "lan"}))
    found = s.candidates("https://landbook.com/pricing")
    assert "land-book.com" in found and "landbook.io" in found
    assert "landbook.com" not in found
    assert "landbook.com" in s.candidates("land-book.com")


def test_suggest_returns_only_live_sites(monkeypatch):
    monkeypatch.setattr(s, "_words", lambda: frozenset({"land", "book"}))

    async def resolves(host):
        return host in ("land-book.com", "www.land-book.com")

    monkeypatch.setattr(s, "_resolves", resolves)
    assert asyncio.run(s.suggest("landbook.com")) == ["https://land-book.com"]
    assert "land-book.com" in s.hint("landbook.com", ["https://land-book.com"])
    assert "WebSearch" in s.hint("x.com", [])


def test_failure_markers():
    assert s.failed("navigation_failed: net::ERR_TUNNEL_CONNECTION_FAILED")
    assert s.failed("chrome-error://chromewebdata/")
    assert not s.failed("https://example.com")
