// One item. The whole card is a link to the original; the ★ is a separate
// button next to it (a button inside a link is invalid HTML and unreachable
// by keyboard). React escapes text in {braces}, so titles can't inject HTML.
import { useState } from "react";
import { formatDuration, safeUrl, thumbnailFor, timeAgo } from "./lib.js";

export default function Card({ card, layout, saved, seen, onOpen, onToggleSave }) {
  const thumbnail = thumbnailFor(card);
  const [broken, setBroken] = useState(false);        // the image 404'd: show the placeholder instead
  const duration = formatDuration(card.duration_seconds);
  const showDescription = layout !== "short" && card.content_type !== "video" && card.description;

  return (
    <li className={`card${seen ? " is-seen" : ""}`} data-id={card.id}>
      {/* noopener: the new tab can't control this one; noreferrer: and isn't told where it came from. */}
      <a className="card-link" href={safeUrl(card.url)} target="_blank" rel="noopener noreferrer"
         onClick={(event) => onOpen(card, layout, event)}>
        <div className={`thumb thumb-${layout}`}>
          {thumbnail && !broken
            ? <img src={thumbnail} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
            : (
              <div className="placeholder" aria-hidden="true">
                <span className="placeholder-source">{card.source.name}</span>
                <span className="placeholder-title">{card.title}</span>
              </div>
            )}
          {duration && <span className="badge duration">{duration}</span>}
          {seen && <span className="badge seen">Seen</span>}
        </div>
        <div className="card-body">
          <h3 className="card-title">{card.title}</h3>
          {showDescription && <p className="card-description">{card.description}</p>}
          <p className="card-meta">
            <span className="card-source">{card.source.name}</span>
            <span aria-hidden="true"> · </span>
            <time dateTime={card.published_at} title={new Date(card.published_at).toLocaleString()}>
              {timeAgo(card.published_at)}
            </time>
          </p>
        </div>
      </a>
      <button type="button" className={`star${saved ? " is-saved" : ""}`} aria-pressed={saved}
              aria-label={saved ? `Remove from saved: ${card.title}` : `Save for later: ${card.title}`}
              onClick={() => onToggleSave(card)}>
        <span aria-hidden="true">{saved ? "★" : "☆"}</span>
      </button>
    </li>
  );
}

/** A grey stand-in with the card's shape, shown while a page loads. */
export function SkeletonCard({ layout }) {
  return (
    <li className="card skeleton" aria-hidden="true">
      <div className={`thumb thumb-${layout}`} />
      <div className="card-body">
        <div className="skeleton-line" />
        <div className="skeleton-line short" />
      </div>
    </li>
  );
}
