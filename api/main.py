"""The Tech Feed API: the app, its startup and shutdown, and its routes.

Run from the project folder:
    .venv/bin/uvicorn api.main:app --reload
"""
import pathlib
from collections.abc import Iterator
from contextlib import asynccontextmanager

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Path, Query, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from ingest.config import load_env_file, require
from .cursor import InvalidCursor, decode_cursor, encode_cursor
from .db import create_pool
from .queries import find_cards, find_item, list_sources
from .schemas import CardPage, Error, Health, ItemDetail, Platform, SourceList


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── Startup: runs once, before the first request ──
    load_env_file()                               # .env → environment (a real env var wins)
    database_url = require("DATABASE_URL")        # stops with a clear error if it's missing
    app.state.pool = create_pool(database_url)    # build the pool (not connected yet)
    app.state.pool.open()                         # now connect

    yield                                         # ← the server handles requests while paused here

    # ── Shutdown: runs once, on Ctrl+C or when the server stops ──
    app.state.pool.close()                        # close every connection


app = FastAPI(title="Tech Feed API", lifespan=lifespan)


@app.get("/health", response_model=Health)
def get_health(request: Request):
    pool = request.app.state.pool
    try:
        with pool.connection() as conn: 
            conn.execute("SELECT 1")
    except psycopg.Error:
        return JSONResponse(status_code=503, content={"status": "degraded", "database": "unreachable"})
    return {"status": "ok", "database": "ok"}


def get_conn(request: Request) -> Iterator[psycopg.Connection]:
    """A dependency: lends each request one connection from the pool.

    FastAPI runs the code before `yield` before the endpoint, passes the
    connection in, and runs the rest after the response is sent, so the
    connection always goes back to the pool, even if the endpoint raised.
    Tests replace this function (app.dependency_overrides) to use their own
    connection. /health doesn't use it: it must catch a failing borrow itself.
    """
    with request.app.state.pool.connection() as conn:
        yield conn


@app.get("/v1/sources", response_model=SourceList)
def get_sources(conn: psycopg.Connection = Depends(get_conn)):
    """Sources the app can filter by: active, with at least one item."""
    return {"items": list_sources(conn)}


@app.get("/v1/items/{item_id}", response_model=ItemDetail,
         responses={404: {"model": Error, "description": "No such item, or its source is disabled"}})
def get_item(item_id: int = Path(ge=1), conn: psycopg.Connection = Depends(get_conn)):
    """One item, with its full description and tags."""
    item = find_item(conn, item_id)
    if item is None:
        # HTTPException stops the endpoint here; FastAPI turns it into
        # 404 {"detail": "item not found"}, the same shape as every error.
        raise HTTPException(status_code=404, detail="item not found")
    return item


# --- the feed and Shorts ------------------------------------------------------

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100            # a client can't ask for the whole table at once
FEED_CACHE_SECONDS = 300       # ingestion runs every few hours: 5 minutes stale is fine

PAGE_ERRORS = {400: {"model": Error, "description": "The cursor isn't one this API made"}}


def card_page(conn, response: Response, *, shorts: bool, cursor: str | None, limit: int, **filters) -> dict:
    """One page of cards plus the cursor for the next one. Shared by /feed and /shorts."""
    try:
        after = decode_cursor(cursor) if cursor is not None else None
    except InvalidCursor:
        # 400, not 422: FastAPI checked it's a string; only we can tell it's not ours.
        raise HTTPException(status_code=400, detail="invalid cursor") from None

    # Ask for one more than the page size: if it comes back, there IS a next
    # page, and we know it without a second COUNT(*) query.
    rows = find_cards(conn, shorts=shorts, limit=limit + 1, after=after, **filters)
    page, has_more = rows[:limit], len(rows) > limit
    next_cursor = encode_cursor(page[-1]["published_at"], page[-1]["id"]) if has_more else None

    # Browsers and CDNs may reuse this response for 5 minutes. Set only on
    # success: an error raised above never carries it.
    response.headers["Cache-Control"] = f"public, max-age={FEED_CACHE_SECONDS}"
    return {"items": page, "next_cursor": next_cursor}


@app.get("/v1/feed", response_model=CardPage, responses=PAGE_ERRORS)
def get_feed(
    response: Response,
    cursor: str | None = Query(None, description="next_cursor from the previous page; omit for the first page"),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    platform: Platform | None = None,
    source_id: int | None = Query(None, ge=1),
    conn: psycopg.Connection = Depends(get_conn),
):
    """Everything except Shorts, newest first. Filter by platform and/or source."""
    return card_page(conn, response, shorts=False, cursor=cursor, limit=limit, platform=platform, source_id=source_id)


@app.get("/v1/shorts", response_model=CardPage, responses=PAGE_ERRORS)
def get_shorts(
    response: Response,
    cursor: str | None = Query(None, description="next_cursor from the previous page; omit for the first page"),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    source_id: int | None = Query(None, ge=1),
    conn: psycopg.Connection = Depends(get_conn),
):
    """YouTube Shorts, newest first. (No platform filter: they're all YouTube.)"""
    return card_page(conn, response, shorts=True, cursor=cursor, limit=limit, source_id=source_id)


# --- the web page ---------------------------------------------------------------
# The React app, built by `npm run build` into frontend/dist. Mounted LAST:
# a mount at "/" matches every path, so everything above (/health, /v1/...)
# must be registered first to win. html=True serves index.html for "/".
# Only if the build exists, so the API (and its tests) run without Node.
FRONTEND_DIR = pathlib.Path(__file__).resolve().parent.parent / "frontend" / "dist"
if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
