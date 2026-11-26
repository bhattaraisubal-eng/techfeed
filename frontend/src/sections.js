// The six tabs. Each says where its pages come from and how to lay them out.
// `load` receives {sourceId, cursor, signal} and returns {items, next_cursor}.
import { fetchFeed, fetchShorts } from "./api.js";

const feedOf = (platform) => (options) => fetchFeed({ platform, ...options });

export const SECTIONS = [
  { id: "videos",     label: "Videos",      layout: "video", load: feedOf("youtube"),    empty: "No videos yet." },
  { id: "shorts",     label: "Shorts",      layout: "short", load: (options) => fetchShorts(options), empty: "No Shorts yet." },
  { id: "podcasts",   label: "Podcasts",    layout: "video", load: feedOf("spotify"),    empty: "No podcast episodes yet." },
  { id: "blogs",      label: "Blogs",       layout: "video", load: feedOf("blog"),       empty: "No articles yet." },
  { id: "hackernews", label: "Hacker News", layout: "video", load: feedOf("hackernews"), empty: "No discussions yet." },
  { id: "papers",     label: "Papers",      layout: "video", load: feedOf("arxiv"),      empty: "No papers yet: arXiv sources are coming soon." },
];

export const findSection = (id) => SECTIONS.find((section) => section.id === id) ?? SECTIONS[0];
