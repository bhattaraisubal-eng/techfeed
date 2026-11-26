// The page's sections. Each one says where its cards come from and how to
// lay them out. Adding a section (say Hacker News) is one more entry here.
import { fetchFeed, fetchShorts } from "./api.js";

export const SECTIONS = [
  { id: "videos",   label: "Videos",   layout: "video",   load: (cursor) => fetchFeed({ platform: "youtube", cursor }) },
  { id: "shorts",   label: "Shorts",   layout: "short",   load: (cursor) => fetchShorts({ cursor }) },
  { id: "podcasts", label: "Podcasts", layout: "podcast", load: (cursor) => fetchFeed({ platform: "spotify", cursor }) },
  { id: "blogs",    label: "Blogs",    layout: "article", load: (cursor) => fetchFeed({ platform: "blog", cursor }) },
];
