"""GET /v1/items/{id}: the detail of one item, and its 404/422 cases.

Uses the test's own connection through a dependency override, for the reason
explained in tests/test_api_sources.py.
"""

from dataclasses import replace
from datetime import UTC, datetime

from fastapi.testclient import TestClient

from api.main import app, get_conn
from ingest.models import ContentType
from ingest.store import upsert_items
from tests.database import DatabaseTestCase
from tests.test_store import ITEM


class ItemTests(DatabaseTestCase):
    def setUp(self):
        super().setUp()
        self.source_id = self.add_source(worker="youtube", locator="UCabc", name="Hello Interview")

    def add_item(self, source_id=None, **changes) -> int:
        item = replace(ITEM, **changes)
        return upsert_items(self.conn, source_id or self.source_id, [item]).new_item_ids[0]

    def get(self, path):
        app.dependency_overrides[get_conn] = lambda: self.conn
        try:
            return TestClient(app).get(path)
        finally:
            app.dependency_overrides.clear()

    def test_returns_the_detail_contract(self):
        item_id = self.add_item(
            source="youtube", source_item_id="v1", content_type=ContentType.VIDEO,
            title="Designing a Rate Limiter", url="https://www.youtube.com/watch?v=v1",
            published_at=datetime(2026, 11, 10, 14, tzinfo=UTC), author="Hello Interview",
            description="Token buckets.", duration_seconds=1834, tags=("system design",),
            thumbnail_url="https://i.ytimg.com/vi/v1/sddefault.jpg",
        )
        response = self.get(f"/v1/items/{item_id}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            "id": item_id, "platform": "youtube", "content_type": "video",
            "title": "Designing a Rate Limiter", "description": "Token buckets.",
            "url": "https://www.youtube.com/watch?v=v1",
            "image_url": "https://i.ytimg.com/vi/v1/sddefault.jpg",
            "author": "Hello Interview", "published_at": "2026-11-10T14:00:00Z",
            "duration_seconds": 1834, "tags": ["system design"],
            "source": {"id": self.source_id, "name": "Hello Interview"},
        })

    def test_raw_is_never_sent(self):
        item_id = self.add_item()
        body = self.get(f"/v1/items/{item_id}").json()
        for internal in ("raw", "source_item_id", "first_seen_at", "last_seen_at", "source_id", "thumbnail_url"):
            self.assertNotIn(internal, body)

    def test_published_at_is_utc_whatever_the_session_timezone(self):
        # Your local database answers in America/New_York, Neon in GMT.
        self.conn.execute("SET TimeZone = 'America/New_York'")
        item_id = self.add_item(published_at=datetime(2026, 11, 10, 14, tzinfo=UTC))
        self.assertEqual(self.get(f"/v1/items/{item_id}").json()["published_at"], "2026-11-10T14:00:00Z")

    def test_the_full_description_is_returned(self):
        long_text = "word " * 400                                  # 2,000 characters
        item_id = self.add_item(description=long_text.strip())
        self.assertEqual(len(self.get(f"/v1/items/{item_id}").json()["description"]), 1999)

    def test_image_falls_back_to_the_source_logo(self):
        def image(thumbnail, logo_url, logo_override):
            self.conn.execute("UPDATE sources SET logo_url = %s, logo_override = %s WHERE id = %s",
                              (logo_url, logo_override, self.source_id))
            item_id = self.add_item(source_item_id=f"img-{thumbnail}-{logo_url}-{logo_override}", thumbnail_url=thumbnail)
            return self.get(f"/v1/items/{item_id}").json()["image_url"]

        self.assertEqual(image("https://t/thumb.jpg", "https://l/logo.png", "https://o/pick.png"), "https://t/thumb.jpg")
        self.assertEqual(image(None, "https://l/logo.png", "https://o/pick.png"), "https://o/pick.png")
        self.assertEqual(image(None, "https://l/logo.png", None), "https://l/logo.png")
        self.assertIsNone(image(None, None, None))

    # --- errors ------------------------------------------------------------

    def test_unknown_id_is_404(self):
        response = self.get("/v1/items/999999")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "item not found"})

    def test_item_of_a_disabled_source_is_404_too(self):
        item_id = self.add_item()
        self.conn.execute("UPDATE sources SET status = 'disabled' WHERE id = %s", (self.source_id,))
        response = self.get(f"/v1/items/{item_id}")
        self.assertEqual((response.status_code, response.json()), (404, {"detail": "item not found"}))

    def test_dormant_sources_are_still_readable(self):
        # 'dormant' = not posting lately; its items are still good content.
        item_id = self.add_item()
        self.conn.execute("UPDATE sources SET status = 'dormant' WHERE id = %s", (self.source_id,))
        self.assertEqual(self.get(f"/v1/items/{item_id}").status_code, 200)

    def test_bad_ids_are_rejected_before_the_query(self):
        for bad in ("abc", "0", "-5", "1.5"):
            with self.subTest(id=bad):
                self.assertEqual(self.get(f"/v1/items/{bad}").status_code, 422)

    def test_a_huge_id_is_just_not_found(self):
        # Bigger than PostgreSQL's bigint: still a clean 404, not a 500.
        self.assertEqual(self.get("/v1/items/99999999999999999999").status_code, 404)
