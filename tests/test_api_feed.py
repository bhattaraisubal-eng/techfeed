"""GET /v1/feed and GET /v1/shorts: order, cursor paging, filters, and errors.

Uses the test's own connection through a dependency override, for the reason
explained in tests/test_api_sources.py.
"""

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from itertools import count

from fastapi.testclient import TestClient

from api.cursor import encode_cursor
from api.main import app, get_conn
from ingest.models import ContentType
from ingest.store import upsert_items
from tests.database import DatabaseTestCase
from tests.test_store import ITEM

NOON = datetime(2026, 11, 10, 12, tzinfo=UTC)


class CardPageTestCase(DatabaseTestCase):
    def setUp(self):
        super().setUp()
        self.source_id = self.add_source(name="OpenAI News")
        self.numbers = count(1)

    def add_item(self, published_at=NOON, source_id=None, **changes) -> int:
        item = replace(ITEM, source_item_id=f"item-{next(self.numbers)}", published_at=published_at, **changes)
        return upsert_items(self.conn, source_id or self.source_id, [item]).new_item_ids[0]

    def add_short(self, published_at=NOON, **changes) -> int:
        return self.add_item(published_at, source="youtube", content_type=ContentType.VIDEO,
                             is_short=True, duration_seconds=45, **changes)

    def get(self, path, **params):
        app.dependency_overrides[get_conn] = lambda: self.conn
        try:
            return TestClient(app).get(path, params=params)
        finally:
            app.dependency_overrides.clear()

    def ids(self, path, **params):
        return [card["id"] for card in self.get(path, **params).json()["items"]]

    def walk(self, path, **params) -> list[int]:
        """Every id, following next_cursor page by page, like the app scrolling down."""
        seen, cursor = [], None
        for _ in range(50):                                   # a loop guard, in case paging never ends
            body = self.get(path, **params, **({"cursor": cursor} if cursor else {})).json()
            seen += [card["id"] for card in body["items"]]
            cursor = body["next_cursor"]
            if cursor is None:
                return seen
        self.fail("paging never ended")


class FeedTests(CardPageTestCase):
    def test_returns_the_card_contract(self):
        item_id = self.add_item(title="Scaling Git", description="How we did it.",
                                thumbnail_url="https://cdn.example/git.png")
        response = self.get("/v1/feed")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"items": [{
            "id": item_id, "platform": "blog", "content_type": "article",
            "title": "Scaling Git", "description": "How we did it.",
            "url": ITEM.url, "image_url": "https://cdn.example/git.png",
            "author": "OpenAI", "published_at": "2026-11-10T12:00:00Z",
            "duration_seconds": None, "source": {"id": self.source_id, "name": "OpenAI News"},
        }], "next_cursor": None})           # a card has no `tags`: that's the detail view

    def test_newest_first_and_ties_by_id(self):
        old = self.add_item(NOON - timedelta(days=1))
        tie_a = self.add_item(NOON)
        tie_b = self.add_item(NOON)          # same moment: the higher id comes first
        new = self.add_item(NOON + timedelta(hours=1))
        self.assertEqual(self.ids("/v1/feed"), [new, tie_b, tie_a, old])

    def test_paging_returns_every_item_exactly_once(self):
        # 7 items, 4 of them at the same moment, read 2 at a time: a page
        # boundary falls in the middle of the tie. With `published_at < x`
        # some would be skipped; with `<=` some would repeat.
        # Added oldest first, so ids grow with time: newest-first is the reverse.
        added = [self.add_item(NOON + timedelta(minutes=m)) for m in (0, 5, 5, 5, 5, 9, 20)]
        self.assertEqual(self.walk("/v1/feed", limit=2), added[::-1])

    def test_a_full_last_page_has_no_next_cursor(self):
        # 4 items, limit 2: page 2 is full but nothing follows it. LIMIT n+1
        # knows that without a third request returning [].
        for minutes in range(4):
            self.add_item(NOON + timedelta(minutes=minutes))
        first = self.get("/v1/feed", limit=2).json()
        second = self.get("/v1/feed", limit=2, cursor=first["next_cursor"]).json()
        self.assertEqual(len(second["items"]), 2)
        self.assertIsNone(second["next_cursor"])

    def test_shorts_future_items_and_disabled_sources_are_left_out(self):
        kept = self.add_item()
        self.add_short()
        self.add_item(datetime.now(UTC) + timedelta(days=1))          # scheduled, not out yet
        disabled = self.add_source(locator="https://gone.example/feed", name="Gone", status="disabled")
        self.add_item(source_id=disabled)
        dormant = self.add_source(locator="https://quiet.example/feed", name="Quiet", status="dormant")
        quiet = self.add_item(NOON - timedelta(days=1), source_id=dormant)
        self.assertEqual(self.ids("/v1/feed"), [kept, quiet])

    def test_description_is_cut_to_280_characters(self):
        self.add_item(NOON, description="x" * 1000)
        self.add_item(NOON - timedelta(hours=1), description=None)
        descriptions = [card["description"] for card in self.get("/v1/feed").json()["items"]]
        self.assertEqual([len(descriptions[0]), descriptions[1]], [280, None])

    def test_filter_by_platform(self):
        self.add_item()
        video = self.add_item(source="youtube", content_type=ContentType.VIDEO)
        self.assertEqual(self.ids("/v1/feed", platform="youtube"), [video])

    def test_filter_by_source(self):
        other = self.add_source(locator="https://other.example/feed", name="Other")
        mine = self.add_item()
        self.add_item(source_id=other)
        self.assertEqual(self.ids("/v1/feed", source_id=self.source_id), [mine])

    def test_unknown_source_is_an_empty_page_not_a_404(self):
        self.add_item()
        self.assertEqual(self.get("/v1/feed", source_id=999999).json(), {"items": [], "next_cursor": None})

    def test_filters_keep_working_across_pages(self):
        other = self.add_source(locator="https://other.example/feed", name="Other")
        mine = [self.add_item(NOON + timedelta(minutes=m)) for m in range(5)]
        for m in range(5):
            self.add_item(NOON + timedelta(minutes=m, seconds=30), source_id=other)
        self.assertEqual(self.walk("/v1/feed", limit=2, source_id=self.source_id), mine[::-1])

    def test_responses_may_be_cached_for_5_minutes(self):
        self.assertEqual(self.get("/v1/feed").headers["cache-control"], "public, max-age=300")

    # --- errors ------------------------------------------------------------

    def test_a_bad_cursor_is_400_and_not_cached(self):
        response = self.get("/v1/feed", cursor="not-a-cursor")
        self.assertEqual((response.status_code, response.json()), (400, {"detail": "invalid cursor"}))
        self.assertNotIn("cache-control", response.headers)

    def test_bad_parameters_are_422(self):
        for params in ({"limit": 0}, {"limit": 101}, {"limit": "ten"},
                       {"platform": "tiktok"}, {"source_id": 0}):
            with self.subTest(**params):
                self.assertEqual(self.get("/v1/feed", **params).status_code, 422)

    def test_limit_100_is_allowed(self):
        self.assertEqual(self.get("/v1/feed", limit=100).status_code, 200)

    def test_empty_database_is_an_empty_page(self):
        self.assertEqual(self.get("/v1/feed").json(), {"items": [], "next_cursor": None})


class ShortsTests(CardPageTestCase):
    def test_only_shorts(self):
        short = self.add_short()
        self.add_item()
        self.assertEqual(self.ids("/v1/shorts"), [short])

    def test_paging_returns_every_short_exactly_once(self):
        added = [self.add_short(NOON + timedelta(minutes=m)) for m in (0, 3, 3, 3, 7)]
        self.assertEqual(self.walk("/v1/shorts", limit=2), added[::-1])

    def test_filter_by_source(self):
        channel = self.add_source(worker="youtube", locator="UCxyz", name="Channel")
        mine = self.add_short(source_id=channel)
        self.add_short()
        self.assertEqual(self.ids("/v1/shorts", source_id=channel), [mine])

    def test_there_is_no_platform_filter(self):
        # An unknown query parameter is ignored by FastAPI, not an error.
        short = self.add_short()
        self.assertEqual(self.ids("/v1/shorts", platform="blog"), [short])

    def test_a_feed_cursor_on_shorts_is_still_just_a_bookmark(self):
        # A cursor is only (published_at, id): it works on either list.
        old, new = self.add_short(NOON), self.add_short(NOON + timedelta(hours=1))
        cursor = encode_cursor(NOON + timedelta(hours=1), new)
        self.assertEqual(self.ids("/v1/shorts", cursor=cursor), [old])

    def test_bad_cursor_is_400(self):
        self.assertEqual(self.get("/v1/shorts", cursor="%%%").status_code, 400)
