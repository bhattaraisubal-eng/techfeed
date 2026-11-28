// One tab's list: channel chips, date groups, skeletons, the waking-up state,
// and infinite scroll. App renders it with key={section.id}, so switching tab
// gives a fresh Feed: chips, pages and scroll state all reset.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Card, { SkeletonCard } from "./Card.jsx";
import { usePagedFeed } from "./hooks.js";
import { groupByDate, isPlainClick, matchesSearch, topChannels, youtubeId } from "./lib.js";
import ShortsViewer from "./ShortsViewer.jsx";

const SKELETONS = { video: 8, short: 12 };
const WAKING_HINT_AFTER_MS = 4000;
const SCROLL_MARGIN_PX = 600;

export default function Feed({ section, sourceId, onSelectSource, query, cardProps, onSeen }) {
  const feed = usePagedFeed(section, sourceId);
  const searching = query.trim() !== "";

  // --- channel chips ---
  // Taken from the unfiltered results and then kept while a chip is selected:
  // otherwise picking "NeetCode" would shrink the row to NeetCode alone.
  const [chips, setChips] = useState([]);
  useEffect(() => {
    if (sourceId === null && feed.items.length) setChips(topChannels(feed.items));
  }, [feed.items, sourceId]);
  const shownChips = chips.length ? chips : topChannels(feed.items);   // e.g. opened from a shared ?source= link

  // --- what to show ---
  const visible = useMemo(() => feed.items.filter((card) => matchesSearch(card, query)), [feed.items, query]);
  const groups = useMemo(() => groupByDate(visible), [visible]);

  // --- infinite scroll ---
  // An invisible element after the list. When it comes within 600px of the
  // viewport, ask for the next page. loadMore() itself refuses if there's no
  // cursor or a request is already in flight.
  const sentinel = useRef(null);
  const { loadMore } = feed;
  // Measures where the sentinel REALLY is now, rather than trusting the last
  // observer event: right after a page lands, that event is stale (the list
  // just grew and pushed the sentinel down), and trusting it would fetch one
  // page too many. Paused while searching: search only filters what's loaded.
  const loadIfNearEnd = useCallback(() => {
    const element = sentinel.current;
    if (searching || !element) return;
    if (element.getBoundingClientRect().top < window.innerHeight + SCROLL_MARGIN_PX) loadMore();
  }, [searching, loadMore]);

  const latest = useRef(loadIfNearEnd);
  useEffect(() => { latest.current = loadIfNearEnd; }, [loadIfNearEnd]);
  const observer = useRef(null);
  useEffect(() => {
    observer.current = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && latest.current(),
      { rootMargin: `${SCROLL_MARGIN_PX}px 0px` },
    );
    observer.current.observe(sentinel.current);
    return () => observer.current.disconnect();
  }, []);
  // After every page lands: re-observe. An observer only reports CHANGES, and
  // when a page arrives very fast (e.g. from the browser cache) it can miss
  // the sentinel leaving the margin, stay stuck on "in view", and then never
  // fire again. Re-observing makes it report the sentinel's position afresh.
  useEffect(() => {
    if (feed.status !== "idle") return;
    observer.current.unobserve(sentinel.current);
    observer.current.observe(sentinel.current);
  }, [feed.status, feed.items.length]);
  // And check right away too: if the sentinel is still within reach (a short
  // page, or an empty page that has a cursor), keep going.
  useEffect(() => { loadIfNearEnd(); }, [loadIfNearEnd]);

  // --- the Shorts viewer ---
  // On the Shorts tab a plain click opens the swipeable viewer at that Short,
  // over the same list the grid shows (search included). It lives here, not in
  // App, because it needs this tab's items and loadMore().
  const [viewerAt, setViewerAt] = useState(null);          // index into `visible`, or null when closed
  const openShort = useCallback((card, layout, event) => {
    onSeen(card.id);
    if (!isPlainClick(event) || !youtubeId(card.url)) return;   // new-tab clicks keep working
    event.preventDefault();
    setViewerAt(visible.findIndex((c) => c.id === card.id));
  }, [visible, onSeen]);
  const closeViewer = useCallback((lastId) => {
    setViewerAt(null);
    // Back in the grid, put the last Short you watched in view.
    requestAnimationFrame(() => document.querySelector(`.card[data-id="${lastId}"]`)?.scrollIntoView({ block: "center" }));
  }, []);
  const shortsProps = section.layout === "short" ? { onOpen: openShort } : null;

  // --- slow first load: Render's free tier may be starting up ---
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (feed.status !== "loading") return setSlow(false);
    const timer = setTimeout(() => setSlow(true), WAKING_HINT_AFTER_MS);
    return () => clearTimeout(timer);
  }, [feed.status]);

  const skeletons = (count) => Array.from({ length: count }, (_, i) => <SkeletonCard key={`s${i}`} layout={section.layout} />);

  return (
    <section aria-label={section.label} aria-busy={feed.status === "loading" || feed.status === "loadingMore"}>
      {shownChips.length > 0 && (
        <div className="chips" role="group" aria-label="Filter by channel">
          <button type="button" className="chip" aria-pressed={sourceId === null} onClick={() => onSelectSource(null)}>
            All channels
          </button>
          {shownChips.map((chip) => (
            <button key={chip.id} type="button" className="chip" aria-pressed={sourceId === chip.id}
                    onClick={() => onSelectSource(sourceId === chip.id ? null : chip.id)}>
              {chip.name}
            </button>
          ))}
        </div>
      )}

      {feed.status === "error" ? (
        <div className="state" role="alert">
          {feed.error?.wakingUp ? (
            <>
              <h2>The feed is waking up</h2>
              <p>It runs on a free server that sleeps when nobody's reading. Give it a few seconds.</p>
            </>
          ) : (
            <>
              <h2>Couldn't load {section.label.toLowerCase()}</h2>
              <p>Something went wrong on our side. Trying again usually works.</p>
            </>
          )}
          <button type="button" className="button" onClick={feed.retry}>Try again</button>
        </div>
      ) : feed.status === "loading" ? (
        <>
          {slow && <p className="notice" role="status">Waking up the feed… the first visit can take up to a minute.</p>}
          <ul className={`grid grid-${section.layout}`}>{skeletons(SKELETONS[section.layout])}</ul>
        </>
      ) : (
        <>
          {groups.map((group) => (
            <div key={group.label} className="date-group">
              <h2 className="group-title">{group.label}</h2>
              <ul className={`grid grid-${section.layout}`}>
                {group.cards.map((card) => <Card key={card.id} card={card} layout={section.layout} {...cardProps(card)} {...shortsProps} />)}
              </ul>
            </div>
          ))}

          {feed.status === "loadingMore" && <ul className={`grid grid-${section.layout}`}>{skeletons(4)}</ul>}

          {feed.status === "moreError" && (
            <div className="state compact" role="alert">
              <p>{feed.error?.wakingUp ? "The feed is waking up." : "Couldn't load more."}</p>
              <button type="button" className="button" onClick={feed.retry}>Try again</button>
            </div>
          )}

          {feed.status === "idle" && !feed.cursor && feed.items.length === 0 && (
            <p className="notice">{section.empty}</p>
          )}
          {searching && visible.length === 0 && feed.items.length > 0 && (
            <p className="notice">No matches for “{query.trim()}” in the {feed.items.length} loaded items.</p>
          )}
          {searching && feed.cursor && feed.status === "idle" && (
            <button type="button" className="button more" onClick={loadMore}>Search older items</button>
          )}
          {feed.status === "idle" && !feed.cursor && feed.items.length > 0 && !searching && (
            <p className="notice">You're all caught up.</p>
          )}
        </>
      )}

      <div ref={sentinel} className="sentinel" aria-hidden="true" />

      {viewerAt !== null && viewerAt >= 0 && (
        // While searching, the viewer stops at the last match: more pages may hold no matches at all.
        <ShortsViewer items={visible} startIndex={viewerAt} onClose={closeViewer} onSeen={onSeen} cardProps={cardProps}
                      loadMore={loadMore} hasMore={Boolean(feed.cursor) && !searching} status={feed.status} onRetry={feed.retry} />
      )}
    </section>
  );
}
