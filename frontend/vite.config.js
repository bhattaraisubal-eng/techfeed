// Vite: the dev server (npm run dev) and the production build (npm run build → dist/).
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],   // compiles JSX (the <div>-in-JavaScript syntax) to plain JS
  server: {
    // In development the page runs on Vite (port 5173) and the API on uvicorn
    // (port 8000): two origins. The proxy forwards /v1 and /health to uvicorn,
    // so the code can always call "/v1/feed", exactly as in production, where
    // FastAPI serves both the page and the API from one origin. No CORS needed.
    proxy: {
      "/v1": "http://127.0.0.1:8000",
      "/health": "http://127.0.0.1:8000",
    },
  },
});
