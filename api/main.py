"""The Tech Feed API: the app, its startup and shutdown, and its routes.

Run from the project folder:
    .venv/bin/uvicorn api.main:app --reload
"""
from collections.abc import Iterator
from contextlib import asynccontextmanager

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Path, Request
from fastapi.responses import JSONResponse

from ingest.config import load_env_file, require
from .db import create_pool
from .queries import find_item, list_sources
from .schemas import Error, Health, ItemDetail, SourceList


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

