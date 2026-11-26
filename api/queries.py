"""Every SQL statement the API runs, one function per query.

These functions take an open connection and return plain Python data
(dicts). They know nothing about HTTP, status codes or Pydantic, so they can
be tested against the test database without starting a server.
"""

from psycopg.rows import dict_row

SOURCES_SQL = """
SELECT s.id,
       s.name,
       s.worker                           AS platform,
       s.homepage_url,
       COALESCE(s.logo_override, s.logo_url) AS logo_url   -- the hand-picked logo wins
  FROM sources s
 WHERE s.status = 'active'
   -- Only sources with something to read: a filter that always shows an
   -- empty feed is worse than no filter (e.g. Uber's hn_search row, whose
   -- worker isn't built yet).
   AND EXISTS (SELECT 1 FROM content_items c WHERE c.source_id = s.id)
 ORDER BY s.tier NULLS LAST, s.name       -- AI labs (tier 1) first, then A-Z
"""


ITEM_SQL = """
SELECT c.id,
       c.platform,
       c.content_type,
       c.title,
       c.description,                     -- in full: this is the detail view
       c.url,
       -- The card image: the item's own, else its source's logo (hand-picked first).
       COALESCE(c.thumbnail_url, s.logo_override, s.logo_url) AS image_url,
       c.author,
       c.published_at,
       c.duration_seconds,
       c.tags,
       -- Built in SQL as {"id": ..., "name": ...}: psycopg turns json into a dict,
       -- which is exactly the shape of SourceRef.
       json_build_object('id', s.id, 'name', s.name) AS source
  FROM content_items c
  JOIN sources s ON s.id = c.source_id
 WHERE c.id = %(item_id)s
   -- A disabled source's items are not part of the product: same answer as
   -- an id that doesn't exist (404), so nothing about them leaks.
   AND s.status <> 'disabled'
"""


def find_item(conn, item_id: int) -> dict | None:
    """One item with the keys of `ItemDetail`, or None if there's no such
    item or its source is disabled."""
    with conn.cursor(row_factory=dict_row) as cur:
        return cur.execute(ITEM_SQL, {"item_id": item_id}).fetchone()


def list_sources(conn) -> list[dict]:
    """Active sources that have at least one item, as dicts with the keys of `Source`."""
    # dict_row: each row comes back as {"id": 12, "name": ...} instead of a
    # tuple, so it maps straight onto the Pydantic model by name.
    with conn.cursor(row_factory=dict_row) as cur:
        return cur.execute(SOURCES_SQL).fetchall()
