// The entry point: find <div id="root"> in index.html and render the app into it.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  // StrictMode: development-only checks. It runs effects twice on purpose to
  // expose bugs like a missing cleanup. It does nothing in the production build.
  <StrictMode>
    <App />
  </StrictMode>,
);
