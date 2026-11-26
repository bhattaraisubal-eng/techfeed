"""The API's database connections: one pool, shared by every request.

Opening a connection is slow (TCP + TLS + login: 100+ ms to Neon), so the
pool opens a few once and lends them out. A request borrows one and gives
it back when it's done.

This module only BUILDS the pool. Opening and closing it happen in
main.py's lifespan (server start and stop); borrowing happens in endpoints.
"""

from psycopg_pool import ConnectionPool

MIN_CONNECTIONS = 1      # one is always ready, so the first request doesn't wait to connect
MAX_CONNECTIONS = 5      # one API process rarely runs more queries at once; Neon's free tier limits connections
WAIT_SECONDS = 3         # how long a request waits for a free connection (the default is 30 s)


def create_pool(database_url: str) -> ConnectionPool:
    """A pool for `database_url`, not connected yet. Call .open() at startup."""
    return ConnectionPool(
        database_url,
        min_size=MIN_CONNECTIONS,
        max_size=MAX_CONNECTIONS,
        timeout=WAIT_SECONDS,
        open=False,
    )

