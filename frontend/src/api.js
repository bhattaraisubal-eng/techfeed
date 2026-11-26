// Every call the page makes to the API, in one place. Components never build
// URLs, so the contract's rules live here and nowhere else:
//   - limit is 24 (the API rejects > 100 with a 422)
//   - platform is one of the five enum values, and never sent to /v1/shorts
//   - next_cursor is passed back exactly as received
//
// Paths are relative ("/v1/feed"): FastAPI serves this page from the API's own
// origin (https://techfeed-api.onrender.com), and in development Vite's proxy
// forwards /v1 to uvicorn. Same code, both places, no CORS.

export const PLATFORMS = Object.freeze(["blog", "youtube", "spotify", "hackernews", "arxiv"]);
export const PAGE_SIZE = 24;
const MAX_LIMIT = 100;

/** A failed request. `wakingUp` = probably Render's free tier starting up:
 *  the network failed, or the proxy answered 502/503/504 while the app booted. */
export class ApiError extends Error {
  constructor(message, { status = null, wakingUp = false } = {}) {
    super(message);
    this.status = status;
    this.wakingUp = wakingUp;
  }
}

async function getPage(path, params, signal) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") query.set(key, String(value));
  }
  let response;
  try {
    response = await fetch(`${path}?${query}`, { signal, headers: { Accept: "application/json" } });
  } catch (error) {
    if (error.name === "AbortError") throw error;           // we cancelled it: not a failure
    throw new ApiError("network error", { wakingUp: true });
  }
  if (!response.ok) {
    // fetch() only rejects on network failure: a 4xx/5xx is checked here.
    throw new ApiError(`${path} answered ${response.status}`, {
      status: response.status, wakingUp: [502, 503, 504].includes(response.status),
    });
  }
  return response.json();                                    // {items, next_cursor}
}

const pageLimit = (limit) => Math.min(Math.max(1, limit), MAX_LIMIT);

/** One page of /v1/feed. platform: one of PLATFORMS, or null for all. */
export function fetchFeed({ platform = null, sourceId = null, cursor = null, limit = PAGE_SIZE, signal } = {}) {
  if (platform !== null && !PLATFORMS.includes(platform)) {
    // A programming error on our side: fail loudly here instead of a 422 later.
    throw new Error(`unknown platform ${JSON.stringify(platform)}`);
  }
  return getPage("/v1/feed", { platform, source_id: sourceId, cursor, limit: pageLimit(limit) }, signal);
}

/** One page of /v1/shorts. Deliberately has no `platform` parameter. */
export function fetchShorts({ sourceId = null, cursor = null, limit = PAGE_SIZE, signal } = {}) {
  return getPage("/v1/shorts", { source_id: sourceId, cursor, limit: pageLimit(limit) }, signal);
}
