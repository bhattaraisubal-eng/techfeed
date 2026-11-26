-- Migration 006: give the Shorts index an `id` column, for GET /v1/shorts's cursor.
--
-- db/schema.sql already has this for new databases. For an existing one:
--   /opt/homebrew/opt/postgresql@17/bin/psql -d techfeed -f db/migrations/006_shorts_page_index.sql
--
-- Apply it to EVERY database the API reads from (local and Neon). Like 005,
-- nothing breaks without it: /v1/shorts is just slower. Safe to run twice.
--
-- The old index was (published_at DESC) only. Paging by (published_at, id)
-- needs id as a tie-breaker, the same reason as the feed index. The new index
-- answers every query the old one did (published_at is still its first
-- column), so the old one is dropped: keeping both would make every insert
-- update two indexes for nothing.

CREATE INDEX IF NOT EXISTS content_items_shorts_page_idx
    ON content_items (published_at DESC, id DESC)
    WHERE is_short;

DROP INDEX IF EXISTS content_items_shorts_idx;
