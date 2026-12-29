"""FastAPI entry point.

Run from the repo root:
    uv run --project backend uvicorn app.main:app --app-dir backend --port 8010 --reload
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import psycopg
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, Response
from psycopg_pool import PoolTimeout

from app.api import account, cards, deck, friends, inventory, legality, printings, sets, trades
from app.config import get_settings
from app.db import close_pool, get_pool, open_pool
from app.services.llm.client import ClaudeFailure

log = logging.getLogger(__name__)
HEALTH_DB_TIMEOUT_SECONDS = 2.0
# /health is public and unlimited (hosts poll it), so it reuses its last answer briefly:
# a flood of health checks costs one database query every few seconds, not one each.
HEALTH_CACHE_SECONDS = 5.0

WEBSITE = "https://mtgdeckwright.com"

# Sent on every response. The API serves JSON, so its policy allows nothing to load or run.
SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=63072000",  # HTTPS only, for two years
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
}
API_CSP = "default-src 'none'; frame-ancestors 'none'"
# FastAPI's documentation pages load Swagger UI and ReDoc from a CDN; they keep no policy.
DOCS_PATHS = frozenset({"/docs", "/docs/oauth2-redirect", "/redoc"})


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    open_pool()
    yield
    close_pool()


app = FastAPI(title="Deckwright API", lifespan=lifespan)
app.include_router(cards.router)
app.include_router(deck.router)
app.include_router(printings.router)
app.include_router(legality.router)
app.include_router(sets.router)
app.include_router(account.router)
app.include_router(inventory.router)
app.include_router(friends.router)
app.include_router(trades.router)
# Compress JSON over 1 KB (a 60-card page is about 48 KB, a sixth of that gzipped). No
# response carries a secret (keys and tokens are never echoed), so compression cannot leak one.
app.add_middleware(GZipMiddleware, minimum_size=1000)


@app.middleware("http")
async def security_headers(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response = await call_next(request)
    for name, value in SECURITY_HEADERS.items():
        response.headers.setdefault(name, value)
    if request.url.path not in DOCS_PATHS:
        response.headers.setdefault("Content-Security-Policy", API_CSP)
    return response


def allow_website(api: FastAPI, origins: tuple[str, ...]) -> None:
    """Let the website's pages call the API (CORS). Exact origins only, and no cookies: the
    sign-in token travels in a header the page sets itself. Added last, so it is outermost
    and refusals (401, 429) are readable by the page too."""
    if origins:
        api.add_middleware(
            CORSMiddleware,
            allow_origins=list(origins),
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-Provider-Key"],
            expose_headers=["Content-Disposition", "Retry-After"],
            max_age=600,
        )


allow_website(app, get_settings().allowed_origins)


@app.exception_handler(ClaudeFailure)
def claude_failure(_: Request, exc: ClaudeFailure) -> JSONResponse:
    """Plain, fixed messages naming the provider; never the key or Anthropic's error body."""
    headers = {"Retry-After": exc.retry_after} if exc.retry_after else None
    return JSONResponse({"detail": exc.message}, status_code=exc.status_code, headers=headers)


@app.exception_handler(RequestValidationError)
def invalid_request(_: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI's default 422 echoes the offending input back; ours never repeats it."""
    errors = [
        {"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")}
        for e in exc.errors()
    ]
    return JSONResponse({"detail": errors}, status_code=422)


@app.get("/", include_in_schema=False)
def front_page() -> RedirectResponse:
    """Nothing to see at the API's own address: people are sent to the website."""
    return RedirectResponse(WEBSITE)


@app.get("/health")
def health() -> JSONResponse:
    """For the host's uptime checks: 200 only if the database answers, else 503.

    No rate limit (hosts poll it often) and no detail in the body beyond up or down. The
    answer is reused for HEALTH_CACHE_SECONDS, so polling it cannot load the database.
    """
    if not _database_up():
        return JSONResponse({"status": "unavailable", "database": "down"}, status_code=503)
    return JSONResponse({"status": "ok", "database": "up"})


_health_lock = threading.Lock()
_health_cache: tuple[float, bool] | None = None  # (checked at, database up)


def _database_up() -> bool:
    global _health_cache
    with _health_lock:  # concurrent checks wait for one query instead of each running one
        now = time.monotonic()
        if _health_cache is not None and now - _health_cache[0] < HEALTH_CACHE_SECONDS:
            return _health_cache[1]
        try:
            with get_pool().connection(timeout=HEALTH_DB_TIMEOUT_SECONDS) as conn:
                conn.execute("SELECT 1")
            up = True
        except (psycopg.Error, PoolTimeout, RuntimeError):
            log.warning("health check: database unreachable")
            up = False
        _health_cache = (time.monotonic(), up)
        return up


def reset_health_cache() -> None:
    """For tests: forget the last health answer."""
    global _health_cache
    with _health_lock:
        _health_cache = None
