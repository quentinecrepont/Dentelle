import { test, after } from "node:test";
import assert from "node:assert/strict";
import { launch, openPlayground, luminanceSpread, closeAll } from "./browser.mjs";

after(closeAll);

test("the playground opens and draws the ribbon", async () => {
  const browser = await launch();
  const { page, errors } = await openPlayground(browser);
  assert.equal(await page.title(), "Dentelle playground");
  assert.equal(await page.locator(".ctx.active .block canvas").count(), 1);
  assert.ok((await luminanceSpread(page, ".page")) > 2);
  assert.deepEqual(errors, []);
});

test("/dentelle/ answers the same page and /nope is a 404", async () => {
  const browser = await launch();
  const { url } = await openPlayground(browser);
  const a = await (await fetch(url("/dentelle"))).text();
  const b = await fetch(url("/dentelle/"));
  assert.equal(b.status, 200);
  assert.equal(await b.text(), a);
  assert.equal((await fetch(url("/nope"))).status, 404);
});
