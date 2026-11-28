import assert from "node:assert/strict";
import { test } from "node:test";
import { installFakeBrowser, ribbonCanvasOf } from "./fake-browser.mjs";

// Imports through the package's own "exports" (self-reference), as a bundler
// resolves them. Alone in its file: the auto ribbon cannot be destroyed, and
// node --test runs each file in its own process.
test("a page that uses senja and senja/auto holds one library and one WebGL context", async () => {
  const browser = installFakeBrowser();
  const block = browser.createTarget();
  block.dataset.senja = "";
  browser.document.body.appendChild(block);

  const senja = await import("senja");
  await import("senja/auto");
  assert.ok(ribbonCanvasOf(block), "senja/auto started a ribbon on the data-senja block");

  const ribbon = senja.createRibbon({ target: browser.createTarget() });
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
  assert.equal(browser.webglContexts, 1);
  ribbon.destroy();
});
