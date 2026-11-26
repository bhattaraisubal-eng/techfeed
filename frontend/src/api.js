// Every call the page makes to the API, in one place. Components never build
// URLs themselves, so if an endpoint changes, only this file changes.

// Relative URLs ("/v1/feed", no host): the page is served from the same origin
// as the API, so the browser sends them to whichever server served the page.
async function getJson(path, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") query.set(key, value);
  }
  const response = await fetch(`${path}?${query}`);
  if (!response.ok) {
    // fetch() only rejects on network failure; a 404 or 500 is a "successful"
    // response, so check the status ourselves.
    throw new Error(`${path} answered ${response.status}`);
  }
  return response.json();
}

/** One page of the feed (no Shorts): {items: [...cards], next_cursor: string | null}.
 *  platform: "youtube", "spotify", "blog", ... or null for every platform. */
export function fetchFeed({ cursor = null, limit = 24, platform = null } = {}) {
  return getJson("/v1/feed", { cursor, limit, platform });
}

/** One page of YouTube Shorts, same shape as fetchFeed. */
export function fetchShorts({ cursor = null, limit = 24 } = {}) {
  return getJson("/v1/shorts", { cursor, limit });
}
