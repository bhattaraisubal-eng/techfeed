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


# --- the feed and Shorts: one query, two lists --------------------------------

FEED_DESCRIPTION_CHARS = 280   # a card shows a teaser; the detail view has it whole

CARDS_SQL = """
SELECT c.id,
       c.platform,
       c.content_type,
       c.title,
       left(c.description, {description_chars}) AS description,
       c.url,
       COALESCE(c.thumbnail_url, s.logo_override, s.logo_url) AS image_url,
       c.author,
       c.published_at,
       c.duration_seconds,
       json_build_object('id', s.id, 'name', s.name) AS source
  FROM content_items c
  JOIN sources s ON s.id = c.source_id
 WHERE {conditions}
 ORDER BY c.published_at DESC, c.id DESC   -- id breaks ties: the order is total
 LIMIT %(limit)s
"""


def find_cards(conn, *, shorts: bool, limit: int, after=None, platform=None, source_id=None) -> list[dict]:
    """Up to `limit` cards, newest first, with the keys of `Card`.

    shorts:    True for the Shorts section, False for the feed (everything else).
    after:     (published_at, id) of the last card already seen, from the cursor.
               Only cards strictly older than it come back.
    platform, source_id: optional filters; None means "don't filter".
    """
    # Each condition is a FIXED piece of SQL; only the values are parameters.
    # That's why building the WHERE this way is safe from SQL injection: user
    # input never becomes SQL text, it only fills %(name)s slots.
    conditions = [
        "c.is_short" if shorts else "NOT c.is_short",   # matches the partial index's WHERE
        "c.published_at <= now()",                       # a post scheduled for tomorrow waits
        "s.status <> 'disabled'",
    ]
    params = {"limit": limit}
    if after is not None:
        # The keyset condition: a row comparison. (a, b) < (x, y) means
        # a < x, OR a = x AND b < y. So items at the SAME moment as the last
        # one seen are split by id instead of all being skipped (with a plain
        # published_at < x) or all repeated (with <=). Postgres reads this
        # straight off the (published_at DESC, id DESC) index.
        conditions.append("(c.published_at, c.id) < (%(after_published)s, %(after_id)s)")
        params["after_published"], params["after_id"] = after
    if platform is not None:
        conditions.append("c.platform = %(platform)s")
        params["platform"] = platform
    if source_id is not None:
        conditions.append("c.source_id = %(source_id)s")
        params["source_id"] = source_id

    sql = CARDS_SQL.format(description_chars=FEED_DESCRIPTION_CHARS, conditions="\n   AND ".join(conditions))
    with conn.cursor(row_factory=dict_row) as cur:
        return cur.execute(sql, params).fetchall()
