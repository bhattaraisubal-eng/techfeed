// The page: a tab per section; the chosen one is in the URL (/#shorts), so a
// refresh, the back button and shared links all land on the same tab.
import { useEffect, useState } from "react";
import { SECTIONS } from "./sections.js";
import Section from "./Section.jsx";

function sectionFromUrl() {
  const id = window.location.hash.slice(1);              // "#shorts" → "shorts"
  return SECTIONS.find((s) => s.id === id) ?? SECTIONS[0];
}

export default function App() {
  const [current, setCurrent] = useState(sectionFromUrl);

  // Back/forward buttons change the hash without a click on our tabs: follow it.
  useEffect(() => {
    const onHashChange = () => setCurrent(sectionFromUrl());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  return (
    <main className="page">
      <header className="masthead">
        <h1>Tech Feed</h1>
        <p>Engineering talks, podcasts and blogs, newest first.</p>
      </header>

      <nav className="tabs" aria-label="Sections">
        {SECTIONS.map((s) => (
          // A real link (href="#videos"): the browser updates the URL and
          // fires hashchange, which sets `current` above.
          <a key={s.id} href={`#${s.id}`} className="tab" aria-current={s.id === current.id ? "page" : undefined}>
            {s.label}
          </a>
        ))}
      </nav>

      {/* key={current.id}: a new tab is a NEW Section, with fresh empty state,
          instead of the old tab's cards briefly showing under the new label. */}
      <Section key={current.id} section={current} />
    </main>
  );
}
