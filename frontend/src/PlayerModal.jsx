// The in-page player, for YouTube videos and Spotify episodes: a native
// <dialog>. showModal() gives us the dim backdrop, Esc to close, and focus
// kept inside the dialog for free. What to embed comes from playerFor() in lib.js.
import { useEffect, useRef } from "react";

// What each embed is allowed to do (the iframe `allow` attribute).
const PERMISSIONS = {
  youtube: "autoplay; encrypted-media; picture-in-picture; fullscreen",
  spotify: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
};

export default function PlayerModal({ playing, onClose }) {
  const dialog = useRef(null);

  useEffect(() => {
    const element = dialog.current;
    if (playing && !element.open) element.showModal();
    if (!playing && element.open) element.close();
  }, [playing]);

  const kind = playing?.player.kind;
  // Shorts get a tall frame; other YouTube videos 16:9; Spotify its own fixed-height card.
  const variant = kind === "youtube" && playing.layout === "short" ? "short" : kind;

  return (
    <dialog ref={dialog} className="player" aria-label={playing ? playing.card.title : "Player"}
            onClose={onClose}
            // A click on the backdrop lands on the <dialog> itself; clicks inside land on its children.
            onClick={(event) => event.target === dialog.current && dialog.current.close()}>
      {playing && (
        <div className={`player-inner player-${variant}`}>
          <header className="player-header">
            <h2>{playing.card.title}</h2>
            <button type="button" className="icon-button" onClick={() => dialog.current.close()} aria-label="Close player">✕</button>
          </header>
          <div className="player-frame">
            {/* Rendered only while open: closing removes the iframe, which stops playback.
                referrerPolicy: YouTube refuses to play embeds that send no referrer. */}
            <iframe src={playing.player.embedUrl} title={playing.card.title}
                    allow={PERMISSIONS[kind]} allowFullScreen loading="eager"
                    referrerPolicy="strict-origin-when-cross-origin" />
          </div>
          <footer className="player-footer">
            <span>{playing.card.source.name}</span>
            {/* The escape hatch: some videos block embedding, and Spotify's
                embed may only play a preview for listeners who aren't logged in. */}
            <a href={playing.player.openUrl} target="_blank" rel="noopener noreferrer">{playing.player.openLabel} ↗</a>
          </footer>
        </div>
      )}
    </dialog>
  );
}
