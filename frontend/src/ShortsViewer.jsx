// Full-screen Shorts: one per screen. Swipe, scroll, or press ↑/↓ (j/k) to move;
// when a Short ends, the next one starts by itself. Near the end of what's
// loaded it asks the feed for the next page, so it never runs dry.
//
// How it works:
// - The list is a scroll container with CSS scroll-snap: the BROWSER snaps
//   each swipe to exactly one Short. No gesture code.
// - The "active" Short is whichever slide fills the screen:
//   round(scrollTop / slideHeight). Every slide is exactly one screen tall.
// - Only the active Short has a live player. The rest are thumbnails:
//   twenty YouTube iframes at once would bring a phone to its knees.
// - "It ended" comes from YouTube's IFrame Player API (youtube.js); a plain
//   iframe can't tell us. If that script can't load, we fall back to a plain
//   iframe: everything still works except auto-advance.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { safeUrl, thumbnailFor, youtubeEmbedUrl, youtubeId, youtubeWatchUrl } from "./lib.js";
import { loadYouTubeApi } from "./youtube.js";

const LOAD_MORE_WHEN_LEFT = 3;   // fetch the next page when 3 or fewer Shorts remain

export default function ShortsViewer({ items, startIndex, onClose, onSeen, cardProps, loadMore, hasMore, status, onRetry }) {
  const dialog = useRef(null);
  const track = useRef(null);
  // 0 … items.length - 1 are Shorts; items.length is the end slide ("loading more" / "all caught up").
  const [active, setActive] = useState(startIndex);
  const card = items[active];

  // Open as a modal, and land on the Short that was clicked. Layout effect:
  // runs before the browser paints, so you never see Short #1 flash by first.
  // (No cleanup: unmounting removes the <dialog>, which closes it. Closing it
  // in a cleanup would fire `close` and unmount us again under StrictMode.)
  useLayoutEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
    track.current.scrollTop = startIndex * track.current.clientHeight;
    track.current.focus({ preventScroll: true });
  }, []);   // [] on purpose: this is about where the viewer OPENS, not where it is later

  const onScroll = () => {
    const element = track.current;
    const index = Math.round(element.scrollTop / element.clientHeight);
    setActive(Math.max(0, Math.min(index, items.length)));   // same value → React skips the re-render
  };

  const goTo = useCallback((index) => {
    const element = track.current;
    const target = Math.max(0, Math.min(index, items.length));
    element.scrollTo({ top: target * element.clientHeight, behavior: "smooth" });   // onScroll updates `active`
  }, [items.length]);

  // Every Short you land on counts as seen.
  useEffect(() => { if (card) onSeen(card.id); }, [card, onSeen]);

  // Running low? Get the next page. loadMore() ignores repeat calls while one is in flight.
  useEffect(() => {
    if (hasMore && status === "idle" && active >= items.length - LOAD_MORE_WHEN_LEFT) loadMore();
  }, [active, items.length, hasMore, status, loadMore]);

  function onKeyDown(event) {
    const step = { ArrowDown: 1, PageDown: 1, j: 1, ArrowUp: -1, PageUp: -1, k: -1 }[event.key];
    if (!step) return;
    event.preventDefault();                 // we move a whole Short, not the browser's 40px
    goTo(active + step);
  }

  const close = () => dialog.current.close();

  return (
    <dialog ref={dialog} className="shorts-viewer" aria-label="Shorts"
            onClose={() => onClose(items[Math.min(active, items.length - 1)]?.id)} onKeyDown={onKeyDown}>
      <ul ref={track} className="shorts-track" tabIndex={-1} onScroll={onScroll}>
        {items.map((item, index) => (
          <ShortSlide key={item.id} card={item} isActive={index === active}
                      // Thumbnails only near the screen; far-away slides stay empty boxes.
                      isNear={Math.abs(index - active) <= 2}
                      onEnded={() => goTo(index + 1)} {...cardProps(item)} />
        ))}
        <li className="short-slide short-end">
          {status === "moreError" ? (
            <div className="state compact" role="alert">
              <p>Couldn't load more Shorts.</p>
              <button type="button" className="button" onClick={onRetry}>Try again</button>
            </div>
          ) : hasMore ? (
            <p className="notice" role="status">Loading more Shorts…</p>
          ) : (
            <p className="notice">You're all caught up.</p>
          )}
        </li>
      </ul>

      <button type="button" className="icon-button shorts-close" onClick={close} aria-label="Close Shorts">✕</button>
      <div className="shorts-nav">
        <button type="button" className="icon-button" onClick={() => goTo(active - 1)} disabled={active === 0} aria-label="Previous Short">↑</button>
        <button type="button" className="icon-button" onClick={() => goTo(active + 1)} disabled={active >= items.length} aria-label="Next Short">↓</button>
      </div>
    </dialog>
  );
}

function ShortSlide({ card, isActive, isNear, onEnded, saved, onToggleSave }) {
  const videoId = youtubeId(card.url);
  const thumbnail = thumbnailFor(card);
  return (
    <li className="short-slide" aria-current={isActive ? "true" : undefined} data-id={card.id}>
      <div className="short-stage">
        {/* The thumbnail stays underneath, so the player loads over a picture, not a blank box. */}
        {isNear && thumbnail && <img src={thumbnail} alt="" decoding="async" />}
        {isActive && videoId && <YouTubeShort videoId={videoId} title={card.title} onEnded={onEnded} />}
      </div>
      <div className="short-info">
        <div className="short-text">
          <p className="short-title">{card.title}</p>
          <p className="short-source">{card.source.name}</p>
        </div>
        <button type="button" className={`icon-button short-star${saved ? " is-saved" : ""}`} aria-pressed={saved}
                aria-label={saved ? `Remove from saved: ${card.title}` : `Save for later: ${card.title}`}
                onClick={() => onToggleSave(card)}>
          <span aria-hidden="true">{saved ? "★" : "☆"}</span>
        </button>
        <a className="short-open" href={videoId ? youtubeWatchUrl(videoId) : safeUrl(card.url)}
           target="_blank" rel="noopener noreferrer">YouTube ↗</a>
      </div>
    </li>
  );
}

/** One live YouTube player that reports when the video ends. */
function YouTubeShort({ videoId, title, onEnded }) {
  const host = useRef(null);
  const [fallback, setFallback] = useState(false);
  // The player is created once per video, but onEnded is a new function every
  // render: read it through a ref so the player always calls the latest one.
  const ended = useRef(onEnded);
  useEffect(() => { ended.current = onEnded; });

  useEffect(() => {
    let player = null;
    let cancelled = false;
    // YT.Player REPLACES the element it's given with its own <iframe>. If that
    // were an element React rendered, React would later trip over the swap; so
    // we hand it a plain <div> React has never seen, inside one React owns.
    const mount = document.createElement("div");
    host.current.append(mount);
    loadYouTubeApi().then((YT) => {
      if (cancelled) return;
      player = new YT.Player(mount, {
        videoId,
        // origin: lets YouTube check who's listening to the player's messages.
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: (event) => { event.target.getIframe().title = title; },
          onStateChange: (event) => { if (event.data === YT.PlayerState.ENDED) ended.current(); },
        },
      });
    }).catch(() => { if (!cancelled) setFallback(true); });
    return () => { cancelled = true; player?.destroy(); mount.remove(); };   // scrolled away: stop and remove
  }, [videoId, title]);

  if (fallback) {
    return (
      <iframe src={youtubeEmbedUrl(videoId)} title={title} allowFullScreen
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin" />
    );
  }
  return <div ref={host} className="short-player" />;
}
