"""The feed's page cursor: a bookmark of the last item a client has seen.

A cursor is (published_at, id) of the last card on a page, packed into an
opaque string like "eyJwIjoiMjAyNi0xMS0xMFQxNDowMDowMCswMDowMCIsImkiOjQyfQ".
The client never reads it, only sends it back, so we're free to change
what's inside later without breaking anyone.

base64 is NOT encryption: anyone can decode it. That's fine, because the
cursor holds nothing secret, and decode_cursor() checks everything in it as
if it came from an attacker (it does come from the internet).
"""

import base64
import binascii
import json
from datetime import UTC, datetime


class InvalidCursor(ValueError):
    """The cursor wasn't made by encode_cursor(): the API answers 400."""


def encode_cursor(published_at: datetime, item_id: int) -> str:
    # Full microseconds, in UTC. Rounding to seconds would break paging: two
    # items 0.3 s apart would compare wrongly and one would be skipped.
    payload = {"p": published_at.astimezone(UTC).isoformat(), "i": item_id}
    raw = json.dumps(payload, separators=(",", ":")).encode()
    # urlsafe: uses - and _ instead of + and /, which mean things in a URL.
    # The trailing "=" padding is dropped for the same reason, re-added on decode.
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[datetime, int]:
    """(published_at, id) back from a cursor, or InvalidCursor if it's not one of ours."""
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4))
        payload = json.loads(raw)
        published_at = datetime.fromisoformat(payload["p"])
        item_id = payload["i"]
    except (binascii.Error, UnicodeDecodeError, ValueError, KeyError, TypeError):
        # `from None`: the client gets a short message, not our parsing internals.
        raise InvalidCursor("invalid cursor") from None

    # Well-formed JSON can still be nonsense: {"p": "2026-11-10", "i": "x"}.
    # (bool is excluded because in Python True is an int.)
    if published_at.tzinfo is None or not isinstance(item_id, int) or isinstance(item_id, bool) or item_id < 1:
        raise InvalidCursor("invalid cursor")
    return published_at, item_id
