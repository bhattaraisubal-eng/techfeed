// The in-page YouTube player: a native <dialog>. showModal() gives us the dim
// backdrop, Esc to close, and focus kept inside the dialog for free.
import { useEffect, useRef } from "react";
import { youtubeEmbedUrl, youtubeWatchUrl } from "./lib.js";

export default function PlayerModal({ playing, onClose }) {
  const dialog = useRef(null);

  useEffect(() => {
    const element = dialog.current;
    if (playing && !element.open) element.showModal();
    if (!playing && element.open) element.close();
  }, [playing]);

  return (
    <dialog ref={dialog} className="player" aria-label={playing ? playing.card.title : "Video player"}
            onClose={onClose}
            // A click on the backdrop lands on the <dialog> itself; clicks inside land on its children.
            onClick={(event) => event.target === dialog.current && dialog.current.close()}>
      {playing && (
        <div className={`player-inner player-${playing.layout}`}>
          <header className="player-header">
            <h2>{playing.card.title}</h2>
            <button type="button" className="icon-button" onClick={() => dialog.current.close()} aria-label="Close player">✕</button>
          </header>
          <div className="player-frame">
            {/* Rendered only while open: closing removes the iframe, which stops playback.
                referrerPolicy: YouTube refuses to play embeds that send no referrer. */}
            <iframe src={youtubeEmbedUrl(playing.id)} title={playing.card.title}
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin" />
          </div>
          <footer className="player-footer">
            <span>{playing.card.source.name}</span>
            {/* The escape hatch: some channels block embedding. */}
            <a href={youtubeWatchUrl(playing.id)} target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a>
          </footer>
        </div>
      )}
    </dialog>
  );
}
