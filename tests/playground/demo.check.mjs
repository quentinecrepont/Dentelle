import { test, after } from "node:test";
import assert from "node:assert/strict";
import { launch, openPlayground, luminanceSpread, closeAll } from "./browser.mjs";

after(closeAll);

// The Sillage demo: a fictional night-train brand, an aurora at the top and its village at the bottom.
test("the demo draws the aurora at the top, the village at the bottom, and says the brand is fictional", async () => {
  const browser = await launch();
  const { page, errors } = await openPlayground(browser, { path: "/dentelle/demo.html" });
  await page.locator(".village").scrollIntoViewIfNeeded();
  assert.equal(await page.locator("#aurora canvas").count(), 1);
  // The photo loads lazily, once the footer comes near. The blurred aurora
  // keeps software rendering busy, so the wait is long.
  await page.waitForFunction(() => {
    const img = document.querySelector(".village");
    return img.complete && img.naturalWidth === 1672;
  }, null, { timeout: 90_000 });
  assert.ok((await luminanceSpread(page, "#aurora")) > 4);
  assert.match(await page.locator("footer .note").innerText(), /fictional brand/);
  assert.equal(await page.locator('footer a[href="/dentelle"]').count(), 1);
  assert.deepEqual(errors, []);
});

test("the demo fits a phone, with no sideways scroll", async () => {
  const browser = await launch();
  const { page, errors } = await openPlayground(browser, { path: "/dentelle/demo.html", viewport: { width: 390, height: 844 } });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0);
  assert.deepEqual(errors, []);
});

test("the playground links to the demo, in a new tab", async () => {
  const browser = await launch();
  const { page } = await openPlayground(browser);
  const link = page.locator(".brand .demo-link");
  assert.equal(await link.getAttribute("href"), "/dentelle/demo.html");
  assert.equal(await link.getAttribute("target"), "_blank");
});
