"""GET /v1/sources: the query (against the test database) and the HTTP route.

Why the route test swaps in the test's own connection: each test writes rows
inside a transaction that is rolled back afterwards (tests/database.py). The
API's pool would use OTHER connections, which can't see uncommitted rows.
Overriding the get_conn dependency hands the route this test's connection,
so it sees exactly the rows the test created. TestClient is used without
`with`, so the app's lifespan (and its pool) never starts.
"""

from dataclasses import replace

from fastapi.testclient import TestClient

from api.main import app, get_conn
from api.queries import list_sources
from ingest.store import upsert_items
from tests.database import DatabaseTestCase
from tests.test_store import ITEM


class SourcesTests(DatabaseTestCase):
    def add(self, name, tier=None, status="active", with_item=True, logo_url=None, logo_override=None, worker="blog"):
        """A source, optionally with one item, so it counts as "has something to read"."""
        source_id = self.add_source(worker=worker, locator=f"https://{name}.example.com/feed", name=name, status=status)
        self.conn.execute("UPDATE sources SET tier = %s, logo_url = %s, logo_override = %s WHERE id = %s",
                          (tier, logo_url, logo_override, source_id))
        if with_item:
            upsert_items(self.conn, source_id, [replace(ITEM, source_item_id=f"https://{name}.example.com/post")])
        return source_id

    def names(self):
        return [s["name"] for s in list_sources(self.conn)]

    # --- the query -------------------------------------------------------

    def test_only_active_sources_with_items(self):
        self.add("Readable")
        self.add("Disabled", status="disabled")
        self.add("Empty", with_item=False)       # like Uber's hn_search row today
        self.assertEqual(self.names(), ["Readable"])

    def test_ordered_by_tier_then_name(self):
        self.add("Zeta Lab", tier=1)
        self.add("Alpha Blog", tier=2)
        self.add("Beta Blog", tier=2)
        self.add("No Tier")                      # NULLS LAST
        self.assertEqual(self.names(), ["Zeta Lab", "Alpha Blog", "Beta Blog", "No Tier"])

    def test_logo_override_wins(self):
        self.add("Both", logo_url="https://feed.example/logo.png", logo_override="https://cdn.example/picked.png")
        self.add("Feed Only", logo_url="https://feed.example/only.png")
        self.add("Neither")
        logos = {s["name"]: s["logo_url"] for s in list_sources(self.conn)}
        self.assertEqual(logos, {"Both": "https://cdn.example/picked.png",
                                 "Feed Only": "https://feed.example/only.png", "Neither": None})

    # --- the route -------------------------------------------------------

    def get(self, path):
        app.dependency_overrides[get_conn] = lambda: self.conn
        try:
            return TestClient(app).get(path)
        finally:
            app.dependency_overrides.clear()

    def test_route_returns_the_contract(self):
        source_id = self.add("Hello Interview", worker="youtube", logo_url="https://yt3.example/a.jpg")
        self.conn.execute("UPDATE sources SET homepage_url = 'https://youtube.com/@hi' WHERE id = %s", (source_id,))
        response = self.get("/v1/sources")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"items": [{
            "id": source_id, "name": "Hello Interview", "platform": "youtube",
            "homepage_url": "https://youtube.com/@hi", "logo_url": "https://yt3.example/a.jpg",
        }]})

    def test_internal_columns_are_not_exposed(self):
        self.add("Some Blog")
        source = self.get("/v1/sources").json()["items"][0]
        for internal in ("worker", "locator", "status", "tier", "last_error", "http_etag", "logo_override"):
            self.assertNotIn(internal, source)

    def test_no_sources_is_an_empty_list_not_an_error(self):
        self.assertEqual(self.get("/v1/sources").json(), {"items": []})
