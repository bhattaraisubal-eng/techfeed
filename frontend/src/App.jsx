// The page: header (search, Saved), tabs, the current tab's Feed (or the
// Saved list), and the YouTube player. Saved/Seen live in localStorage.
import { useCallback, useMemo, useState } from "react";
import Card from "./Card.jsx";
import Feed from "./Feed.jsx";
import { useDebounced, useStoredState, useUrlState } from "./hooks.js";
import { groupByDate, matchesSearch, playerFor } from "./lib.js";
import PlayerModal from "./PlayerModal.jsx";
import { SECTIONS, findSection } from "./sections.js";

const SEEN_LIMIT = 5000;   // keep storage small: the oldest "seen" ids drop off

// A plain click opens the player; cmd/ctrl/shift/middle-click keep the
// browser's "open in new tab" behaviour.
const isPlainClick = (event) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export default function App() {
  const [{ tab, sourceId }, navigate] = useUrlState();
  const section = findSection(tab);

  const [searchInput, setSearchInput] = useState("");
  const query = useDebounced(searchInput, 250);        // filtering waits until typing pauses

  // Saved: {id: card}, the whole card, so it shows even when not in the loaded pages.
  const [saved, setSaved, savedReady] = useStoredState("techfeed:saved", {});
  const [seenIds, setSeenIds] = useStoredState("techfeed:seen", []);
  const seen = useMemo(() => new Set(seenIds), [seenIds]);
  const [showSaved, setShowSaved] = useState(false);
  const [playing, setPlaying] = useState(null);         // {card, player, layout} while the player is open

  const markSeen = useCallback((id) => {
    setSeenIds((ids) => (ids.includes(id) ? ids : [id, ...ids].slice(0, SEEN_LIMIT)));
  }, [setSeenIds]);

  const toggleSave = useCallback((card) => {
    setSaved((current) => {
      const next = { ...current };
      if (next[card.id]) delete next[card.id];
      else next[card.id] = card;
      return next;
    });
  }, [setSaved]);

  const openCard = useCallback((card, layout, event) => {
    markSeen(card.id);
    const player = playerFor(card);                      // YouTube or Spotify; null for everything else
    if (!player || !isPlainClick(event)) return;         // no player: the link opens a new tab
    event.preventDefault();
    setPlaying({ card, player, layout });
  }, [markSeen]);

  const cardProps = (card) => ({ saved: Boolean(saved[card.id]), seen: seen.has(card.id), onOpen: openCard, onToggleSave: toggleSave });

  const savedCards = useMemo(() => Object.values(saved)
    .sort((a, b) => b.published_at.localeCompare(a.published_at))   // ISO UTC strings sort as dates
    .filter((card) => matchesSearch(card, query)), [saved, query]);
  const savedCount = Object.keys(saved).length;

  function goToTab(event, id) {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    setShowSaved(false);
    navigate({ tab: id, sourceId: null });
  }

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="./" onClick={(event) => goToTab(event, SECTIONS[0].id)}>Tech Feed</a>
        <input className="search" type="search" placeholder="Search titles and channels" aria-label="Search loaded items"
               value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
        <button type="button" className="saved-toggle" aria-pressed={showSaved} onClick={() => setShowSaved((on) => !on)}>
          <span aria-hidden="true">★</span> Saved{savedReady && <span className="count">{savedCount}</span>}
        </button>
      </header>

      <nav className="tabs" aria-label="Sections">
        {SECTIONS.map((s) => (
          <a key={s.id} className="tab" href={`?tab=${s.id}`} onClick={(event) => goToTab(event, s.id)}
             aria-current={!showSaved && s.id === section.id ? "page" : undefined}>
            {s.label}
          </a>
        ))}
      </nav>

      <main className="content">
        {showSaved ? (
          <section aria-label="Saved items">
            {!savedReady ? null : savedCards.length === 0 ? (
              <p className="notice">{savedCount ? `No saved items match “${query.trim()}”.` : "Nothing saved yet. Tap ☆ on any card to keep it here."}</p>
            ) : groupByDate(savedCards).map((group) => (
              <div key={group.label} className="date-group">
                <h2 className="group-title">{group.label}</h2>
                <ul className="grid grid-video">
                  {group.cards.map((card) => <Card key={card.id} card={card} layout="video" {...cardProps(card)} />)}
                </ul>
              </div>
            ))}
          </section>
        ) : (
          <Feed key={section.id} section={section} sourceId={sourceId} query={query} cardProps={cardProps}
                onSelectSource={(id) => navigate({ tab: section.id, sourceId: id })} />
        )}
      </main>

      <PlayerModal playing={playing} onClose={() => setPlaying(null)} />
    </div>
  );
}
