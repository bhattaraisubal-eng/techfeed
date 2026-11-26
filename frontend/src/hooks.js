// Small reusable hooks: the URL as state, debouncing, and localStorage.
import { useCallback, useEffect, useRef, useState } from "react";
import { appendUnique } from "./lib.js";

// --- the address bar ---------------------------------------------------------------

function readUrl() {
  const params = new URLSearchParams(window.location.search);
  const source = Number(params.get("source"));
  return { tab: params.get("tab"), sourceId: Number.isInteger(source) && source >= 1 ? source : null };
}

/** {tab, sourceId} kept in the URL (?tab=shorts&source=12), so every view can
 *  be shared and the back button works. Uses the History API: no router needed
 *  for one page. */
export function useUrlState() {
  const [state, setState] = useState(readUrl);

  useEffect(() => {
    const onPop = () => setState(readUrl());                // back / forward
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((next) => {
    const params = new URLSearchParams();
    if (next.tab) params.set("tab", next.tab);
    if (next.sourceId) params.set("source", String(next.sourceId));
    const url = `${window.location.pathname}${params.size ? `?${params}` : ""}`;
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, "", url);
    setState({ tab: next.tab ?? null, sourceId: next.sourceId ?? null });
  }, []);

  return [state, navigate];
}

// --- debouncing ----------------------------------------------------------------------

/** `value`, but only after it stopped changing for `delay` ms. */
export function useDebounced(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);                       // a new keystroke cancels the old timer
  }, [value, delay]);
  return debounced;
}

// --- localStorage ----------------------------------------------------------------------

/** A value persisted in localStorage under `key`.
 *
 *  It starts as `initial` and reads storage only AFTER mount (in an effect),
 *  never during render: on a server-rendered page, render runs where there is
 *  no localStorage, and reading it there would make the server's HTML differ
 *  from the browser's first render (a hydration mismatch). `hydrated` tells
 *  callers when the stored value has been loaded.
 *  Every access is wrapped in try/catch: private windows and blocked storage throw. */
export function useStoredState(key, initial) {
  const [value, setValue] = useState(initial);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) setValue(JSON.parse(raw));
    } catch {
      // unreadable or corrupt: keep `initial`
    }
    setHydrated(true);
  }, [key]);

  useEffect(() => {
    if (!hydrated) return;                                  // don't overwrite storage with `initial`
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // full or blocked: the feature still works for this visit
    }
  }, [key, value, hydrated]);

  return [value, setValue, hydrated];
}

// --- the feed's pages ------------------------------------------------------------------

const FIRST_PAGE = { items: [], cursor: null, status: "loading", error: null };

/** Pages of one section, for infinite scroll. Starts over whenever `section`
 *  or `sourceId` changes.
 *
 *  status: "loading"     first page on its way (show skeletons)
 *          "idle"        ready; loadMore() fetches the next page if `cursor`
 *          "loadingMore" a next page is on its way
 *          "error"       the first page failed (show the waking-up screen)
 *          "moreError"   a next page failed (keep the list, offer a retry) */
export function usePagedFeed(section, sourceId) {
  const [state, setState] = useState(FIRST_PAGE);
  const [attempt, setAttempt] = useState(0);         // bumped by retry() to re-run the first load
  // A ref, not state: it changes instantly, so a second observer callback in
  // the same moment sees `true` and does nothing. ("No fetch in flight.")
  const inFlight = useRef(false);
  const controller = useRef(null);

  useEffect(() => {
    const current = new AbortController();
    controller.current = current;
    inFlight.current = true;
    setState(FIRST_PAGE);
    section.load({ sourceId, cursor: null, signal: current.signal })
      .then((page) => setState({ items: page.items, cursor: page.next_cursor, status: "idle", error: null }))
      .catch((error) => error.name !== "AbortError" && setState({ ...FIRST_PAGE, status: "error", error }))
      .finally(() => { if (!current.signal.aborted) inFlight.current = false; });
    // Cleanup: switching tab/channel aborts whatever this section still has in
    // flight, so a slow old answer can never land in the new list.
    return () => { current.abort(); inFlight.current = false; };
  }, [section, sourceId, attempt]);

  const loadMore = useCallback(() => {
    if (inFlight.current || state.status !== "idle" || !state.cursor) return;
    inFlight.current = true;
    const current = controller.current;
    setState((s) => ({ ...s, status: "loadingMore" }));
    // The cursor goes back exactly as the API sent it: we never look inside.
    section.load({ sourceId, cursor: state.cursor, signal: current.signal })
      .then((page) => setState((s) => ({
        ...s, items: appendUnique(s.items, page.items), cursor: page.next_cursor, status: "idle",
      })))
      .catch((error) => error.name !== "AbortError" && setState((s) => ({ ...s, status: "moreError", error })))
      .finally(() => { if (!current.signal.aborted) inFlight.current = false; });
  }, [section, sourceId, state.cursor, state.status]);

  const retry = useCallback(() => {
    if (state.status === "moreError") setState((s) => ({ ...s, status: "idle", error: null }));  // the sentinel asks again
    else setAttempt((n) => n + 1);
  }, [state.status]);

  return { ...state, loadMore, retry };
}
