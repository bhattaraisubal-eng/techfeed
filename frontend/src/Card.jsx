// One item in the feed. Everything shown comes straight from the API's Card.
// React escapes text in {braces}, so a title containing <script> is shown as
// text, never run: that's why we never use dangerouslySetInnerHTML here.

// "3h ago", "2d ago": Intl formats it in the reader's language.
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "narrow" });
function timeAgo(iso) {
  const seconds = (new Date(iso) - Date.now()) / 1000;
  for (const [unit, size] of [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]]) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

function duration(seconds) {
  if (!seconds) return null;
  const h = Math.floor(seconds / 3600), m = Math.round((seconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

// Only follow http(s) links: a feed could, in theory, send "javascript:...".
const safeUrl = (url) => (/^https?:\/\//i.test(url) ? url : undefined);

// layout: "video" | "short" | "podcast" | "article", set by the section.
// Same data every time; only what's shown and where changes (see styles.css).
export default function Card({ card, layout = "article" }) {
  const meta = [duration(card.duration_seconds), timeAgo(card.published_at)].filter(Boolean).join(" · ");
  const showDescription = card.description && (layout === "podcast" || layout === "article");
  return (
    <li className={`card card-${layout}`}>
      {/* noopener: the opened tab can't control this one. noreferrer: don't tell it where we came from. */}
      <a href={safeUrl(card.url)} target="_blank" rel="noopener noreferrer">
        <div className="thumb">
          {card.image_url
            ? <img src={card.image_url} alt="" loading="lazy" />  // lazy: only downloaded when scrolled near
            : <span aria-hidden="true">{card.source.name[0]}</span>}
        </div>
        <div className="body">
          <p className="source">{card.source.name}</p>
          <h2>{card.title}</h2>
          {showDescription && <p className="description">{card.description}</p>}
          <p className="meta">
            <time dateTime={card.published_at} title={new Date(card.published_at).toLocaleString()}>{meta}</time>
          </p>
        </div>
      </a>
    </li>
  );
}
