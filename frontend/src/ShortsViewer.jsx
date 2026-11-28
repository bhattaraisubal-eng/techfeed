// Full-screen Shorts: one per screen. Swipe, scroll, or press ↑/↓ (j/k) to move;
// when a Short ends, the next one starts by itself. Near the end of what's
// loaded it asks the feed for the next page, so it never runs dry.
//
// How it works:
// - The list is a scroll container with CSS scroll-snap: the BROWSER snaps
//   each swipe to exactly one Short. No gesture code.
// - ONE YouTube player for the whole viewer. When the scroll comes to rest on
//   a Short, that player switches video (loadVideoById). Why one: browsers
//   grant "may play with sound" to a player, not to a page. Phones (Safari
//   above all) refuse sound until the user taps; a new player per Short would
//   forget that tap every time. One player remembers it.
// - The player sits INSIDE the scrolling list, positioned over the current
//   Short's stage: it slides away with its Short as you swipe, and a swipe
//   that starts on the video still scrolls the list.
// - Autoplay with sound is tried first. If the browser blocks it (the video
//   isn't playing 1.5 s later), we play muted and offer "Tap to unmute".
//   That button sits BESIDE the player, never on it: YouTube's API policies
//   don't allow anything on top of an embedded player. The strictest browsers
//   only accept sound from a tap INSIDE the player; then the video keeps
//   playing muted and the button becomes a hint to tap YouTube's own 🔊.
//   Either way, one tap is enough: the next Shorts play in the same player.
// - Mouse wheel / trackpad: a small nudge commits to the next Short. Without
//   that, a gentle flick moves less than half a screen and the snap pulls it
//   straight back. Touch screens keep the browser's own swipe.
// - "It ended" comes from YouTube's IFrame Player API (youtube.js). If that
//   script can't load, each Short gets a plain iframe: no auto-advance.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { safeUrl, thumbnailFor, youtubeEmbedUrl, youtubeId, youtubeWatchUrl } from "./lib.js";
import { loadYouTubeApi } from "./youtube.js";

const LOAD_MORE_WHEN_LEFT = 3;     // fetch the next page when 3 or fewer Shorts remain
const SETTLE_MS = 120;             // no scroll events for this long = the swipe has come to rest
const AUTOPLAY_CHECK_MS = 1500;    // not playing by then = the browser blocked sound
const NUDGE = 0.08;                // mouse/trackpad: moving 8% of a screen = "go to the next one"
const UNMUTE_CHECK_MS = 400;
const MUTE_POLL_MS = 1000;         // YouTube has no "volume changed" event: check while we show the button

// YT.PlayerState values (the API's own constants, before the script has loaded)
const ENDED = 0, PLAYING = 1, BUFFERING = 3;

export default function ShortsViewer({ items, startIndex, onClose, onSeen, cardProps, loadMore, hasMore, status, onRetry }) {
  const dialog = useRef(null);
  const track = useRef(null);
  const layer = useRef(null);       // the box the player lives in, moved over the current Short
  const host = useRef(null);        // the element inside it that the player takes over

  // Slides 0 … items.length - 1 are Shorts; items.length is the end slide ("loading more" / "all caught up").
  // `active`: nearest slide right now (changes mid-swipe). `settled`: where the scroll came to rest; it plays.
  const [active, setActive] = useState(startIndex);
  const [settled, setSettled] = useState(startIndex);
  const card = items[settled];
  const videoId = card ? youtubeId(card.url) : null;

  const player = useRef(null);
  const loadedVideo = useRef(youtubeId(items[startIndex].url));
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [soundHint, setSoundHint] = useState(false);     // our button can't unmute here: point at YouTube's own

  const lastSlide = items.length;
  const clamp = (index) => Math.max(0, Math.min(index, lastSlide));

  // --- open, and land on the Short that was clicked ---
  // Layout effect: before the first paint, so you never see Short #1 flash by.
  // (No cleanup: unmounting removes the <dialog>, which closes it. Closing it
  // in a cleanup would fire `close` and unmount us again under StrictMode.)
  useLayoutEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
    track.current.scrollTop = startIndex * track.current.clientHeight;
    track.current.focus({ preventScroll: true });
  }, []);   // [] on purpose: this is about where the viewer OPENS, not where it is later

  // --- put the player over the settled Short's stage ---
  // Both live inside the scrolling list, so offsetTop/offsetLeft are positions
  // within it: the player then scrolls along exactly like the slide does.
  const place = useCallback(() => {
    const stage = track.current?.querySelectorAll(".short-stage")[settled];
    const box = layer.current;
    if (!stage || !box) return;
    Object.assign(box.style, {
      top: `${stage.offsetTop}px`, left: `${stage.offsetLeft}px`,
      width: `${stage.offsetWidth}px`, height: `${stage.offsetHeight}px`,
    });
  }, [settled]);
  useLayoutEffect(place, [place, items.length]);
  useEffect(() => {
    window.addEventListener("resize", place);            // rotating a phone changes every size
    return () => window.removeEventListener("resize", place);
  }, [place]);

  // --- scrolling ---
  const settleTimer = useRef(null);
  const steering = useRef(false);      // our own smooth scroll is under way: don't nudge again
  const [finePointer] = useState(() => window.matchMedia("(hover: hover) and (pointer: fine)").matches);

  const goTo = useCallback((index) => {
    const element = track.current;
    const target = Math.max(0, Math.min(index, items.length));
    steering.current = true;
    element.scrollTo({ top: target * element.clientHeight, behavior: "smooth" });   // onScroll does the rest
  }, [items.length]);

  const onScroll = () => {
    const element = track.current;
    const height = element.clientHeight;
    const nearest = () => clamp(Math.round(element.scrollTop / height));
    setActive(nearest());                                  // same value → React skips the re-render
    // Mouse/trackpad: a nudge away from the resting Short commits to the next
    // one in that direction (scroll events fire for wheels over the video too).
    // Past half a screen the snap already carries it forward, so only small moves need help.
    const offset = element.scrollTop - settled * height;
    const small = Math.abs(offset) > NUDGE * height && Math.abs(offset) < height / 2;
    if (finePointer && !steering.current && small) goTo(settled + Math.sign(offset));
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => { steering.current = false; setSettled(nearest()); }, SETTLE_MS);
  };

  // The player calls these long after it was created: read the latest through refs.
  const next = useRef(null);
  useEffect(() => { next.current = () => goTo(settled + 1); });

  // Sound was refused: keep playing, muted. (Called by YouTube's onAutoplayBlocked
  // event, and by our own check in case that event never comes.)
  const playMuted = useCallback(() => {
    const p = player.current;
    if (!p) return;
    p.mute();
    p.playVideo();
    setMuted(true);
  }, []);

  // --- the one player ---
  useEffect(() => {
    let cancelled = false;
    // YT.Player REPLACES the element it's given with its own <iframe>. If that
    // were an element React rendered, React would later trip over the swap; so
    // we hand it a plain <div> React has never seen, inside one React owns.
    const mount = document.createElement("div");
    host.current.append(mount);
    loadYouTubeApi().then((YT) => {
      if (cancelled) return;
      player.current = new YT.Player(mount, {
        videoId: loadedVideo.current,
        // origin: lets YouTube check who's listening to the player's messages.
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: () => setReady(true),
          onStateChange: (event) => { if (event.data === ENDED) next.current(); },
          onAutoplayBlocked: () => playMuted(),
        },
      });
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      clearTimeout(settleTimer.current);
      player.current?.destroy();
      player.current = null;
      mount.remove();
    };
  }, []);

  // --- play whatever the scroll settled on ---
  const autoplayTimer = useRef(null);
  useEffect(() => {
    const p = player.current;
    clearTimeout(autoplayTimer.current);
    if (!ready || !p) return;
    if (!videoId) { p.pauseVideo(); return; }              // resting on the end slide
    if (loadedVideo.current !== videoId) {
      p.loadVideoById(videoId);                            // same player, new video: keeps the sound permission
      loadedVideo.current = videoId;
    } else {
      p.playVideo();                                       // e.g. back from the end slide
    }
    p.getIframe().title = card.title;
    setMuted(p.isMuted());
    // Did it actually start? If not, the browser blocked sound: go muted.
    autoplayTimer.current = setTimeout(() => {
      const state = p.getPlayerState();
      if (state !== PLAYING && state !== BUFFERING && state !== ENDED) playMuted();
    }, AUTOPLAY_CHECK_MS);
    return () => clearTimeout(autoplayTimer.current);
  }, [ready, videoId, card, playMuted]);

  // While muted, notice when sound comes on some other way (YouTube's own 🔊).
  useEffect(() => {
    if (!muted) return;
    const timer = setInterval(() => {
      if (player.current && !player.current.isMuted()) { setMuted(false); setSoundHint(false); }
    }, MUTE_POLL_MS);
    return () => clearInterval(timer);
  }, [muted]);

  const unmute = () => {
    const p = player.current;
    if (!p) return;
    p.unMute();                                            // a real tap: browsers allow sound from here on
    p.playVideo();
    setMuted(false);
    // The strictest browsers stop a video that gains sound from a tap outside
    // the player. Then: back to playing muted, and point at YouTube's own 🔊.
    setTimeout(() => {
      const state = p.getPlayerState();
      const withSound = (state === PLAYING || state === BUFFERING) && !p.isMuted();
      if (player.current !== p || withSound) return;
      playMuted();
      setSoundHint(true);
    }, UNMUTE_CHECK_MS);
  };
  const toggleMute = () => {
    const p = player.current;
    if (!p) return;
    if (p.isMuted()) unmute();
    else { p.mute(); setMuted(true); }
  };

  // Every Short the scroll rests on counts as seen.
  useEffect(() => { if (card) onSeen(card.id); }, [card, onSeen]);

  // Running low? Get the next page. loadMore() ignores repeat calls while one is in flight.
  useEffect(() => {
    if (hasMore && status === "idle" && active >= items.length - LOAD_MORE_WHEN_LEFT) loadMore();
  }, [active, items.length, hasMore, status, loadMore]);

  function onKeyDown(event) {
    if (event.key === "m") { toggleMute(); return; }
    const step = { ArrowDown: 1, PageDown: 1, j: 1, ArrowUp: -1, PageUp: -1, k: -1 }[event.key];
    if (!step) return;
    event.preventDefault();                 // we move a whole Short, not the browser's 40px
    goTo(active + step);
  }

  const close = () => dialog.current.close();

  return (
    <dialog ref={dialog} className="shorts-viewer" aria-label="Shorts"
            onClose={() => onClose(items[Math.min(settled, items.length - 1)]?.id)} onKeyDown={onKeyDown}>
      <ul ref={track} className="shorts-track" tabIndex={-1} onScroll={onScroll}>
        {items.map((item, index) => (
          <ShortSlide key={item.id} card={item} isCurrent={index === settled}
                      // Thumbnails only near the screen; far-away slides stay empty boxes.
                      isNear={Math.abs(index - active) <= 2 || index === settled}
                      plainPlayer={failed && index === settled} {...cardProps(item)} />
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
        {/* The one player. Hidden on the end slide and if the API never loaded. */}
        <li ref={layer} className="shorts-layer" hidden={!videoId || failed} data-video-id={videoId ?? ""}>
          <div ref={host} className="short-player" />
        </li>
      </ul>

      {muted && videoId && (soundHint ? (
        <p className="unmute" role="status"><span aria-hidden="true">🔇</span> Tap 🔊 on the video for sound</p>
      ) : (
        <button type="button" className="unmute" onClick={unmute}>
          <span aria-hidden="true">🔇</span> Tap to unmute
        </button>
      ))}

      <button type="button" className="icon-button shorts-close" onClick={close} aria-label="Close Shorts">✕</button>
      <div className="shorts-nav">
        <button type="button" className="icon-button" onClick={() => goTo(active - 1)} disabled={active === 0} aria-label="Previous Short">↑</button>
        <button type="button" className="icon-button" onClick={() => goTo(active + 1)} disabled={active >= items.length} aria-label="Next Short">↓</button>
      </div>
    </dialog>
  );
}

function ShortSlide({ card, isCurrent, isNear, plainPlayer, saved, onToggleSave }) {
  const videoId = youtubeId(card.url);
  const thumbnail = thumbnailFor(card);
  return (
    <li className="short-slide" aria-current={isCurrent ? "true" : undefined} data-id={card.id}>
      <div className="short-stage">
        {/* The thumbnail shows while the player switches video, and while you swipe. */}
        {isNear && thumbnail && <img src={thumbnail} alt="" decoding="async" />}
        {plainPlayer && videoId && (
          <iframe src={youtubeEmbedUrl(videoId)} title={card.title} allowFullScreen
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin" />
        )}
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
