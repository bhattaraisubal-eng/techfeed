// Unit tests for lib.js, with Node's built-in test runner (no extra packages).
// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  appendUnique, dateGroup, formatDuration, groupByDate, isPlainClick, matchesSearch, playerFor, safeUrl,
  spotifyEpisodeId, thumbnailFor, topChannels, youtubeId,
} from "./lib.js";

const card = (over = {}) => ({
  id: 1, title: "Designing a Rate Limiter", url: "https://example.com/post", image_url: null,
  published_at: "2026-11-26T10:00:00Z", source: { id: 7, name: "Hello Interview" }, ...over,
});

test("youtubeId understands every YouTube link shape", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=wrfbI5eyLAI",
    "https://youtube.com/watch?v=wrfbI5eyLAI&t=42",
    "https://m.youtube.com/watch?v=wrfbI5eyLAI",
    "https://youtu.be/wrfbI5eyLAI",
    "https://www.youtube.com/shorts/wrfbI5eyLAI",
    "https://www.youtube.com/embed/wrfbI5eyLAI",
    "https://www.youtube.com/live/wrfbI5eyLAI",
  ]) assert.equal(youtubeId(url), "wrfbI5eyLAI", url);
});

test("youtubeId rejects everything else", () => {
  for (const url of [
    "https://example.com/watch?v=wrfbI5eyLAI",          // not YouTube
    "https://www.youtube.com/@HelloInterview",           // a channel, not a video
    "https://www.youtube.com/watch?v=short",              // not 11 characters
    "https://evil.youtube.com.example.com/watch?v=wrfbI5eyLAI",
    "not a url", "",
  ]) assert.equal(youtubeId(url), null, url);
});

test("thumbnail: YouTube is always hqdefault, built from the id", () => {
  const video = card({ url: "https://www.youtube.com/watch?v=wrfbI5eyLAI", image_url: "https://i.ytimg.com/vi/wrfbI5eyLAI/sddefault.jpg" });
  assert.equal(thumbnailFor(video), "https://i.ytimg.com/vi/wrfbI5eyLAI/hqdefault.jpg");
});

test("thumbnail: SVGs and missing images give the placeholder (null)", () => {
  assert.equal(thumbnailFor(card({ image_url: "https://news.ycombinator.com/y18.svg" })), null);
  assert.equal(thumbnailFor(card({ image_url: "https://x.example/logo.SVG?v=2" })), null);
  assert.equal(thumbnailFor(card({ image_url: null })), null);
  assert.equal(thumbnailFor(card({ image_url: "https://cdn.example/a.png" })), "https://cdn.example/a.png");
});

test("formatDuration: m:ss under an hour, h:mm:ss above", () => {
  assert.equal(formatDuration(5), "0:05");
  assert.equal(formatDuration(75), "1:15");
  assert.equal(formatDuration(3600), "1:00:00");
  assert.equal(formatDuration(3725), "1:02:05");
  assert.equal(formatDuration(32280), "8:58:00");
  for (const none of [null, undefined, 0, -3, NaN]) assert.equal(formatDuration(none), null);
});

test("dateGroup: Today, This week, Earlier in the reader's local time", () => {
  const now = new Date(2026, 10, 26, 15, 0);                       // 26 Nov, 3 pm local
  assert.equal(dateGroup(new Date(2026, 10, 26, 0, 1).toISOString(), now), "Today");
  assert.equal(dateGroup(new Date(2026, 10, 25, 23, 59).toISOString(), now), "This week");
  assert.equal(dateGroup(new Date(2026, 10, 20, 0, 0).toISOString(), now), "This week");
  assert.equal(dateGroup(new Date(2026, 10, 19, 23, 59).toISOString(), now), "Earlier");
  assert.equal(dateGroup("garbage", now), "Earlier");
});

test("groupByDate keeps order inside groups and drops empty groups", () => {
  const now = new Date(2026, 10, 26, 15, 0);
  const a = card({ id: 1, published_at: new Date(2026, 10, 26, 9).toISOString() });
  const b = card({ id: 2, published_at: new Date(2026, 10, 1).toISOString() });
  const c = card({ id: 3, published_at: new Date(2026, 9, 1).toISOString() });
  assert.deepEqual(groupByDate([a, b, c], now).map((g) => [g.label, g.cards.map((x) => x.id)]),
    [["Today", [1]], ["Earlier", [2, 3]]]);
});

test("topChannels: most frequent first, ties by name, capped", () => {
  const s = (id, name) => card({ source: { id, name } });
  const cards = [s(1, "B"), s(2, "A"), s(1, "B"), s(3, "C"), s(2, "A"), s(1, "B")];
  assert.deepEqual(topChannels(cards).map((c) => [c.name, c.count]), [["B", 3], ["A", 2], ["C", 1]]);
  assert.equal(topChannels(cards, 2).length, 2);
});

test("matchesSearch: title or channel, case-insensitive", () => {
  const c = card();
  assert.ok(matchesSearch(c, "rate LIMITER"));
  assert.ok(matchesSearch(c, "hello"));
  assert.ok(matchesSearch(c, "   "));
  assert.ok(!matchesSearch(c, "kubernetes"));
});

test("appendUnique never duplicates an id", () => {
  const merged = appendUnique([card({ id: 1 }), card({ id: 2 })], [card({ id: 2 }), card({ id: 3 })]);
  assert.deepEqual(merged.map((c) => c.id), [1, 2, 3]);
});

test("isPlainClick: only an unmodified left click", () => {
  const click = (over = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over });
  assert.ok(isPlainClick(click()));
  for (const over of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }]) {
    assert.ok(!isPlainClick(click(over)), JSON.stringify(over));
  }
});

test("safeUrl only allows http(s)", () => {
  assert.equal(safeUrl("https://a.example"), "https://a.example");
  assert.equal(safeUrl("javascript:alert(1)"), undefined);
});

test("spotifyEpisodeId understands episode links, and nothing else", () => {
  const id = "1on0uaHs2oWCMwWPId8KSh";
  assert.equal(spotifyEpisodeId(`https://open.spotify.com/episode/${id}`), id);
  assert.equal(spotifyEpisodeId(`https://open.spotify.com/episode/${id}?si=abc123`), id);
  assert.equal(spotifyEpisodeId(`https://open.spotify.com/intl-de/episode/${id}`), id);
  for (const url of [
    `https://open.spotify.com/show/${id}`,          // a show, not an episode
    `https://open.spotify.com/track/${id}`,         // music
    `https://evil.example/episode/${id}`,
    "https://open.spotify.com/episode/tooShort",
    "not a url",
  ]) assert.equal(spotifyEpisodeId(url), null, url);
});

test("playerFor: YouTube, Spotify, or null (open a new tab)", () => {
  const yt = playerFor(card({ url: "https://www.youtube.com/watch?v=wrfbI5eyLAI" }));
  assert.deepEqual(yt, {
    kind: "youtube", embedUrl: "https://www.youtube.com/embed/wrfbI5eyLAI?autoplay=1",
    openUrl: "https://www.youtube.com/watch?v=wrfbI5eyLAI", openLabel: "Open on YouTube",
  });
  const sp = playerFor(card({ url: "https://open.spotify.com/episode/1on0uaHs2oWCMwWPId8KSh" }));
  assert.deepEqual(sp, {
    kind: "spotify", embedUrl: "https://open.spotify.com/embed/episode/1on0uaHs2oWCMwWPId8KSh",
    openUrl: "https://open.spotify.com/episode/1on0uaHs2oWCMwWPId8KSh", openLabel: "Open in Spotify",
  });
  assert.equal(playerFor(card({ url: "https://example.com/post" })), null);
});
