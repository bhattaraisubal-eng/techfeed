"""The API's contract: the exact shape of every response, as Pydantic models.

These are deliberately NOT the database tables. Each model lists only what
clients may see (no `raw`, no health columns), under the API's own names.
"""

from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, AwareDatetime, BaseModel

# The values `platform` can take. A Literal makes the contract exact: an
# unexpected value (say a new worker nobody mapped yet) is a loud 500 on our
# side, never a surprise value in the app.
Platform = Literal["blog", "youtube", "spotify", "hackernews", "arxiv"]
ContentType = Literal["video", "podcast_episode", "discussion", "article", "paper"]


def _to_utc(moment: datetime) -> datetime:
    return moment.astimezone(UTC)


# A timestamp that is always sent as UTC ("2026-11-10T14:00:00Z").
# PostgreSQL returns timestamptz in the *session's* timezone, which differs
# between databases (your local one: America/New_York; Neon: GMT). Converting
# here makes the output identical wherever the API runs. AwareDatetime
# rejects a datetime with no timezone instead of guessing one.
UtcDatetime = Annotated[AwareDatetime, AfterValidator(_to_utc)]


class Error(BaseModel):
    """Every error response: {"detail": "..."}. Listed in /docs for each endpoint's errors."""

    detail: str


class Health(BaseModel):
    status: str
    database: str


class Source(BaseModel):
    """One source the app can filter by: a blog, channel, show, or HN list."""

    id: int
    name: str
    platform: Platform
    homepage_url: str | None     # None: the CSV left it empty
    logo_url: str | None         # logo_override, else the logo the source provides; None if neither


class SourceList(BaseModel):
    """GET /v1/sources. The same `items` envelope as the feed, without a cursor:
    about 75 sources fit in one response. Adding next_cursor later won't break clients."""

    items: list[Source]


class SourceRef(BaseModel):
    """The source of an item, nested in it: just enough to label the card.
    A nested object (not flat source_id/source_name) so it can grow later."""

    id: int
    name: str


class Card(BaseModel):
    """One item as the feed shows it. GET /v1/feed and /v1/shorts return these."""

    id: int
    platform: Platform
    content_type: ContentType
    title: str
    description: str | None      # the feed cuts it to 280 characters; ItemDetail has it whole
    url: str                     # the original: the app opens it
    image_url: str | None        # thumbnail_url, else the source's logo; None: show a placeholder
    author: str | None
    published_at: UtcDatetime
    duration_seconds: int | None # videos and podcasts; None for articles
    source: SourceRef


class ItemDetail(Card):
    """GET /v1/items/{id}: everything a Card has, plus the item's tags.

    Inheriting from Card means the two can't drift apart: a field added to
    Card appears here too. `description` is the same field, but here it's
    the full text (the query doesn't shorten it).
    """

    tags: list[str]


class CardPage(BaseModel):
    """GET /v1/feed and /v1/shorts: one page of cards.

    next_cursor: pass it back as ?cursor= for the next page; None means this
    is the last page. Clients must treat it as an opaque string.
    """

    items: list[Card]
    next_cursor: str | None
