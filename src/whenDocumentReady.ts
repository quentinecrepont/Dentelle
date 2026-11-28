/** Runs `start` once the page's HTML is parsed: now, or on DOMContentLoaded. */
export function whenDocumentReady(start: () => void): void {
  if (document.readyState !== "loading") {
    start();
  } else {
    document.addEventListener("DOMContentLoaded", () => start(), { once: true });
  }
}
