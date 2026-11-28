// Loads YouTube's IFrame Player API (https://developers.google.com/youtube/iframe_api_reference)
// once, on first use. We need it for one thing a plain <iframe> can't do:
// tell our page when a video has ENDED, so the Shorts viewer can move on.
//
// The script calls window.onYouTubeIframeAPIReady when it's ready; we turn
// that callback into a Promise so callers can just `await loadYouTubeApi()`.

let ready = null;   // one shared Promise: a second caller waits for the same script

export function loadYouTubeApi() {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const previous = window.onYouTubeIframeAPIReady;          // don't break anyone else waiting on it
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      ready = null;                                           // blocked or offline: allow a retry later
      script.remove();
      reject(new Error("YouTube player API failed to load"));
    };
    document.head.append(script);
  });
  return ready;
}
