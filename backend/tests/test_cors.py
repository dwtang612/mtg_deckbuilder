"""Which websites may call the API from a browser."""

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import allow_website

SITE = "https://mtgdeckwright.com"


def client(*origins: str) -> TestClient:
    api = FastAPI()

    @api.get("/thing")
    def thing():
        raise HTTPException(429, "Slow down.", headers={"Retry-After": "5"})

    allow_website(api, origins)
    return TestClient(api)


def test_the_website_can_call_and_read_refusals():
    resp = client(SITE).get("/thing", headers={"Origin": SITE})
    assert resp.status_code == 429
    assert resp.headers["access-control-allow-origin"] == SITE
    assert "Retry-After" in resp.headers["access-control-expose-headers"]
    assert "access-control-allow-credentials" not in resp.headers


@pytest.mark.parametrize("origin", ["https://evil.example", "http://mtgdeckwright.com", "null"])
def test_other_sites_cannot(origin):
    resp = client(SITE).get("/thing", headers={"Origin": origin})
    assert "access-control-allow-origin" not in resp.headers


def test_no_configured_site_means_no_site():
    resp = client().get("/thing", headers={"Origin": SITE})
    assert "access-control-allow-origin" not in resp.headers


def test_the_sign_in_and_key_headers_pass_the_browsers_check():
    resp = client(SITE).options(
        "/thing",
        headers={
            "Origin": SITE,
            "Access-Control-Request-Method": "DELETE",
            "Access-Control-Request-Headers": "authorization,content-type,x-provider-key",
        },
    )
    assert resp.status_code == 200


def test_origins_setting(monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", f"{SITE}/, http://localhost:3000")
    assert get_settings().allowed_origins == (SITE, "http://localhost:3000")
    for bad in ("*", "mtgdeckwright.com", "https://a.com/path", "https://*.a.com"):
        monkeypatch.setenv("ALLOWED_ORIGINS", bad)
        with pytest.raises(ValueError, match="exact origins"):
            get_settings()
