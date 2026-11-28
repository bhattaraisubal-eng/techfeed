// Pure helpers: no React, no network, no browser APIs. Everything here is
// unit-tested in lib.test.js (run: npm test).

// --- YouTube -------------------------------------------------------------------

const YOUTUBE_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com",
]);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** The 11-character video id of a YouTube link, or null for any other URL. */
export function youtubeId(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!YOUTUBE_HOSTS.has(parsed.hostname)) return null;
  let id;
  if (parsed.hostname === "youtu.be") {
    id = parsed.pathname.slice(1);                                  // youtu.be/<id>
  } else if (parsed.pathname === "/watch") {
    id = parsed.searchParams.get("v");                              // /watch?v=<id>
  } else {
    id = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];  // /shorts/<id> etc.
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

export const youtubeEmbedUrl = (id) => `https://www.youtube.com/embed/${id}?autoplay=1`;
export const youtubeWatchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

// --- Spotify -------------------------------------------------------------------

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;   // Spotify ids are 22 base-62 characters

/** The id of a Spotify episode link (open.spotify.com/episode/<id>, optionally
 *  with a /intl-xx/ language prefix), or null for any other URL. */
export function spotifyEpisodeId(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname !== "open.spotify.com") return null;
  const id = parsed.pathname.match(/^(?:\/intl-[a-z-]+)?\/episode\/([^/]+)$/i)?.[1];
  return id && SPOTIFY_ID.test(id) ? id : null;
}

// --- the in-page player -------------------------------------------------------------

/** How to play a card inside the page, or null to just open its link.
 *  {kind, embedUrl, openUrl, openLabel}: one place decides, so the click
 *  handler and the modal don't care which service it is. */
export function playerFor(card) {
  const video = youtubeId(card.url);
  if (video) {
    return { kind: "youtube", embedUrl: youtubeEmbedUrl(video), openUrl: youtubeWatchUrl(video), openLabel: "Open on YouTube" };
  }
  const episode = spotifyEpisodeId(card.url);
  if (episode) {
    return {
      kind: "spotify",
      embedUrl: `https://open.spotify.com/embed/episode/${episode}`,
      openUrl: `https://open.spotify.com/episode/${episode}`,
      openLabel: "Open in Spotify",
    };
  }
  return null;
}

// --- thumbnails ------------------------------------------------------------------

/** The image to show for a card, or null for the titled placeholder.
 *  YouTube: always hqdefault, built from the video id (the API's sddefault has
 *  black bars and clipped text). SVGs are skipped: Hacker News's is a tiny logo. */
export function thumbnailFor(card) {
  const id = youtubeId(card.url);
  if (id) return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  const image = card.image_url;
  if (!image || /\.svg(?:[?#]|$)/i.test(image)) return null;
  return image;
}

// --- durations -------------------------------------------------------------------

/** 75 → "1:15", 3725 → "1:02:05". null/0/negative → null (no badge). */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// --- date groups -------------------------------------------------------------------

export const DATE_GROUPS = ["Today", "This week", "Earlier"];
const DAY_MS = 86_400_000;

/** "Today" = the reader's current calendar day (local time); "This week" = the
 *  6 days before it; everything older (or unparseable) is "Earlier". */
export function dateGroup(iso, now = new Date()) {
  const published = new Date(iso);
  if (Number.isNaN(published.getTime())) return "Earlier";
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (published >= startOfToday) return "Today";               // includes any clock skew into the future
  if (published >= new Date(startOfToday.getTime() - 6 * DAY_MS)) return "This week";
  return "Earlier";
}

/** [{label, cards}] in DATE_GROUPS order, empty groups left out. Keeps the
 *  API's order (newest first) inside each group. */
export function groupByDate(cards, now = new Date()) {
  const groups = new Map(DATE_GROUPS.map((label) => [label, []]));
  for (const card of cards) groups.get(dateGroup(card.published_at, now)).push(card);
  return DATE_GROUPS.filter((label) => groups.get(label).length).map((label) => ({ label, cards: groups.get(label) }));
}

/** "3h ago" style, for the card's meta line. */
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "narrow" });
export function timeAgo(iso, now = Date.now()) {
  const seconds = (new Date(iso) - now) / 1000;
  for (const [unit, size] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]]) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

// --- channels and search ------------------------------------------------------------

/** The channels in `cards`, most cards first (ties: name A-Z), at most `max`. */
export function topChannels(cards, max = 12) {
  const counts = new Map();
  for (const { source } of cards) {
    const entry = counts.get(source.id) ?? { id: source.id, name: source.name, count: 0 };
    entry.count += 1;
    counts.set(source.id, entry);
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, max);
}

/** Case-insensitive match on title or channel name. Empty query matches everything. */
export function matchesSearch(card, query) {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  return card.title.toLocaleLowerCase().includes(q) || card.source.name.toLocaleLowerCase().includes(q);
}

/** Append a page to what's loaded, dropping any id already present. The cursor
 *  already guarantees no overlap; this is a cheap safety net for React keys. */
export function appendUnique(loaded, page) {
  const seen = new Set(loaded.map((card) => card.id));
  return [...loaded, ...page.filter((card) => !seen.has(card.id))];
}

/** A plain left click. Cmd/ctrl/shift/alt- and middle-clicks mean "open in a
 *  new tab", so those keep the browser's normal link behaviour. */
export const isPlainClick = (event) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** Only follow http(s) links: a feed could, in theory, send "javascript:...". */
export const safeUrl = (url) => (/^https?:\/\//i.test(url) ? url : undefined);
