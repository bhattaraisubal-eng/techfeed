// One section's list: loads its first page, then more on "Load more".
// (This is the logic that was in App.jsx, now one copy per section.)
import { useEffect, useState } from "react";
import Card from "./Card.jsx";

export default function Section({ section }) {
  const [cards, setCards] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    section.load(null)
      .then((page) => {
        if (ignore) return;
        setCards(page.items);
        setNextCursor(page.next_cursor);
      })
      .catch((err) => !ignore && setError(err.message))
      .finally(() => !ignore && setLoading(false));
    return () => { ignore = true; };
  }, [section]);

  function loadMore() {
    setLoading(true);
    section.load(nextCursor)
      .then((page) => {
        setCards((previous) => [...previous, ...page.items]);
        setNextCursor(page.next_cursor);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  return (
    <section aria-label={section.label}>
      {error && <p className="notice">Couldn't load {section.label.toLowerCase()} ({error}). Try refreshing.</p>}

      <ul className={`cards cards-${section.layout}`}>
        {cards.map((card) => <Card key={card.id} card={card} layout={section.layout} />)}
      </ul>

      {loading && <p className="notice">Loading…</p>}
      {!loading && !error && cards.length === 0 && <p className="notice">Nothing here yet.</p>}
      {!loading && nextCursor && <button className="more" onClick={loadMore}>Load more</button>}
      {!loading && !nextCursor && cards.length > 0 && <p className="notice">You're all caught up.</p>}
    </section>
  );
}
