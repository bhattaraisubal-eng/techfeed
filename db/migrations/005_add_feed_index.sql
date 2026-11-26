-- Migration 005: the index behind GET /v1/feed's cursor pagination.
--
-- db/schema.sql already has this for new databases. For an existing one:
--   /opt/homebrew/opt/postgresql@17/bin/psql -d techfeed -f db/migrations/005_add_feed_index.sql
--
-- Apply it to EVERY database the API reads from (local and Neon). Unlike
-- 001-004, nothing breaks without it: the feed just gets slow, because
-- PostgreSQL must sort every row to find the newest 21. Safe to run twice.
--
-- Building an index briefly blocks writes to the table. At ~11k rows that's
-- well under a second; on a huge table you'd use CREATE INDEX CONCURRENTLY.

CREATE INDEX IF NOT EXISTS content_items_feed_idx
    ON content_items (published_at DESC, id DESC)
    WHERE NOT is_short;
