"""api/cursor.py: a cursor survives the round trip, and junk is always InvalidCursor.

No database needed: these are pure functions.
"""

import base64
import json
import unittest
from datetime import UTC, datetime, timedelta, timezone

from api.cursor import InvalidCursor, decode_cursor, encode_cursor


def forge(payload) -> str:
    """A cursor someone built by hand: valid base64, contents of our choosing."""
    return base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")


class CursorTests(unittest.TestCase):
    def test_round_trip(self):
        moment = datetime(2026, 11, 10, 14, 0, tzinfo=UTC)
        self.assertEqual(decode_cursor(encode_cursor(moment, 42)), (moment, 42))

    def test_microseconds_are_kept(self):
        # Two items 0.3 s apart must stay apart, or a page boundary loses one.
        moment = datetime(2026, 11, 10, 14, 0, 0, 300_000, tzinfo=UTC)
        self.assertEqual(decode_cursor(encode_cursor(moment, 7))[0], moment)

    def test_the_same_moment_in_another_timezone_gives_the_same_cursor(self):
        # Local Postgres answers in New York time, Neon in GMT: same bookmark either way.
        utc = datetime(2026, 11, 10, 14, 0, tzinfo=UTC)
        new_york = utc.astimezone(timezone(timedelta(hours=-5)))
        self.assertEqual(encode_cursor(new_york, 1), encode_cursor(utc, 1))

    def test_it_is_url_safe(self):
        cursor = encode_cursor(datetime(2026, 11, 10, 14, 0, 0, 123_456, tzinfo=UTC), 2**62)
        self.assertRegex(cursor, r"^[A-Za-z0-9_-]+$")    # no + / = to escape in ?cursor=

    def test_junk_is_rejected(self):
        junk = {
            "empty": "",
            "not base64": "!!!",
            "base64 but not json": base64.urlsafe_b64encode(b"hello").decode(),
            "not utf-8": base64.urlsafe_b64encode(b"\xff\xfe").decode(),
            "json list": forge([1, 2]),
            "missing id": forge({"p": "2026-11-10T14:00:00+00:00"}),
            "missing date": forge({"i": 1}),
            "date not a string": forge({"p": 123, "i": 1}),
            "bad date": forge({"p": "yesterday", "i": 1}),
            "no timezone": forge({"p": "2026-11-10T14:00:00", "i": 1}),
            "id a string": forge({"p": "2026-11-10T14:00:00+00:00", "i": "1"}),
            "id a bool": forge({"p": "2026-11-10T14:00:00+00:00", "i": True}),
            "id a float": forge({"p": "2026-11-10T14:00:00+00:00", "i": 1.5}),
            "id zero": forge({"p": "2026-11-10T14:00:00+00:00", "i": 0}),
        }
        for name, cursor in junk.items():
            with self.subTest(name), self.assertRaises(InvalidCursor):
                decode_cursor(cursor)

    def test_invalid_cursor_is_a_value_error(self):
        # So a caller that only knows ValueError still catches it.
        self.assertTrue(issubclass(InvalidCursor, ValueError))


if __name__ == "__main__":
    unittest.main()
