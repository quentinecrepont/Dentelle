import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, openPlayground, luminanceSpread, closeAll } from "./browser.mjs";
import { startingSettings, toCode } from "../../playground/settings.js";
import { buildLink, htmlSnippet, npmSnippet, jsonText } from "../../playground/export.js";

let browser;
before(async () => {
  browser = await launch();
});
after(closeAll);

const blueHour = startingSettings("blue-hour");
/** 0.6's README code for a fixed Blue Hour page: plain Blue Hour since 0.7. */
const OLD_FIXED_CODE = "s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ";

/**
 * Opens the playground in a fresh context (a clean localStorage), closed when
 * the test ends. The ribbon starts paused (reduced motion), which leaves
 * SwiftShader's time to the page. `init` runs before the page's own script,
 * given `initArg`.
 */
async function open(t, { path, init, initArg, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  if (init) await context.addInitScript(init, initArg);
  const opened = await openPlayground(browser, { context, path });
  return { ...opened, origin: new URL(opened.page.url()).origin };
}

const text = (page, selector) => page.locator(selector).textContent();
const pressed = (locator) => locator.getAttribute("aria-pressed");
const blockButton = (page, id) => page.locator(`.blocks button[data-block="${id}"]`);
const tab = (page, name) => page.locator("#export-dialog .segmented").getByRole("button", { name, exact: true });
const PAGE = '.ctx[data-ctx="page"]';

/** Waits until the ribbon of the active block has drawn its first frame. */
async function ribbonDrawn(page) {
  await page.waitForFunction(() => document.querySelector(".ctx.active .block canvas")?.width > 0);
}

/** Where the ribbon's layer and the mock page's visible frame are, in CSS pixels. */
const boxes = (page) => page.evaluate((selector) => {
  const frame = document.querySelector(selector).getBoundingClientRect();
  const layer = document.querySelector(`${selector} .block`).getBoundingClientRect();
  const hero = document.querySelector(`${selector} h2`).getBoundingClientRect();
  return { frame: { top: frame.top, bottom: frame.bottom }, layer: { top: layer.top, bottom: layer.bottom }, heroBottom: hero.bottom };
}, PAGE);

/** Scrolls the mock page to `screens` screens down, then waits two frames. */
const scrollMock = (page, screens) => page.locator(PAGE).evaluate((el, n) => new Promise((resolve) => {
  el.scrollTop = el.clientHeight * n;
  requestAnimationFrame(() => requestAnimationFrame(resolve));
}), screens);

/** The ribbon's own canvas: the spread of its luminance, 0 to 255. */
const canvasSpread = (page) => page.locator(`${PAGE} .block canvas`).evaluate((canvas) => {
  const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0, sumSq = 0;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += y;
    sumSq += y * y;
  }
  const n = data.length / 4;
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
});

const near = (a, b, label) => assert.ok(Math.abs(a - b) <= 1, `${label}: ${a} vs ${b}`);

async function openExport(page) {
  await page.locator("#export").click();
  await page.waitForFunction(() => document.getElementById("export-dialog").open);
}

/** The block buttons, the frame and the page's own scroll width, against the window. */
const fits = (page) => page.evaluate(() => {
  const [blocks, frame] = [".blocks", ".page"].map((s) => document.querySelector(s).getBoundingClientRect());
  return {
    inside: [blocks, frame].every((box) => box.left >= 0 && box.right <= innerWidth),
    below: frame.top >= blocks.bottom,
    frameBottom: frame.bottom,
    innerHeight,
    sideways: document.scrollingElement.scrollWidth > innerWidth,
  };
});

test("Page shows a long mock page, with the ribbon on a layer one screen high", async (t) => {
  const { page, errors } = await open(t);
  const button = blockButton(page, "page");
  assert.equal(await button.textContent(), "Page");
  assert.equal(await page.locator(".blocks button:last-child").getAttribute("data-block"), "page");
  await button.click();
  assert.equal(await pressed(button), "true");
  assert.equal(await pressed(blockButton(page, "footer")), "false");
  assert.equal(await page.locator(PAGE).isVisible(), true);
  assert.equal(await page.locator('.ctx[data-ctx="header"]').isVisible(), false);
  assert.equal(await page.locator("canvas").count(), 1);
  assert.equal(await page.locator(`${PAGE} .block canvas`).count(), 1);
  await ribbonDrawn(page);
  assert.ok((await luminanceSpread(page, ".page")) > 2, "the page shows something");
  assert.ok((await canvasSpread(page)) > 2, "the ribbon is not blank");

  // A long page: it scrolls inside the frame, over two screens and more.
  const { scrollHeight, clientHeight } = await page.locator(PAGE).evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }));
  assert.ok(scrollHeight > 2 * clientHeight, `a long page: ${scrollHeight} for a ${clientHeight} screen`);
  const { frame, layer } = await boxes(page);
  near(layer.top, frame.top, "the layer starts at the top");
  near(layer.bottom, frame.bottom, "the layer is one screen high");
  // The page's color is the ribbon's background, as on the exported <body>.
  assert.equal(await page.locator(PAGE).evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(18, 19, 21)");
  assert.deepEqual(errors, []);
});

test("Page has no Background choice: its layer is always the fixed one", async (t) => {
  const { page, errors } = await open(t);
  await blockButton(page, "page").click();
  assert.equal(await page.getByRole("group", { name: "Page background" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Scrolls with the page" }).count(), 0);
  assert.equal(await page.locator(".stage button").count(), 4, "the four preview buttons, nothing else");
  assert.equal(await page.locator(`${PAGE} .block`).evaluate((el) => getComputedStyle(el).position), "sticky");
  // Every starting point shows it the same way.
  for (const id of ["afterglow", "nacreous-cloud"]) {
    await page.locator(`[data-preset="${id}"]`).click();
    assert.equal(await page.locator(`${PAGE} .block`).evaluate((el) => getComputedStyle(el).position), "sticky", id);
  }
  assert.deepEqual(errors, []);
});

test("the layer stays behind while the content scrolls over it", async (t) => {
  const { page, errors } = await open(t);
  await blockButton(page, "page").click();
  await ribbonDrawn(page);
  for (const screens of [1, 2, 9]) {
    await scrollMock(page, screens);
    const { frame, layer, heroBottom } = await boxes(page);
    near(layer.top, frame.top, `the layer stays at the top, ${screens} screens down`);
    near(layer.bottom, frame.bottom, `the layer fills the frame, ${screens} screens down`);
    assert.ok(heroBottom <= frame.top, `the content scrolled, ${screens} screens down`);
  }
  assert.ok((await canvasSpread(page)) > 2, "the ribbon still shows");
  await scrollMock(page, 0);
  const back = await boxes(page);
  near(back.layer.top, back.frame.top, "back at the top");
  assert.deepEqual(errors, []);
});

test("Export with Page gives the <body> snippet, document.body and a block=page link", async (t) => {
  const { page, errors, origin } = await open(t);
  await blockButton(page, "page").click();
  await openExport(page);
  const html = await text(page, "#export-text");
  assert.equal(html, htmlSnippet(blueHour, "page"));
  assert.ok(html.includes('<body data-dentelle="blue-hour" style="background-color: #121315">'));
  assert.ok(html.endsWith("</body>"));
  assert.equal(await text(page, "#export-link"), buildLink(origin, toCode(blueHour), "page"));
  assert.equal(await text(page, "#export-code"), "s1.e30");

  await tab(page, "npm").click();
  const npm = await text(page, "#export-text");
  assert.equal(npm, npmSnippet(blueHour, "page", "blue-hour"));
  assert.ok(npm.includes("  target: document.body,\n"));
  assert.ok(!npm.includes("attachment"));
  await tab(page, "JSON").click();
  assert.equal(await page.locator("#export-json").inputValue(), jsonText(blueHour));
  await tab(page, "Claude Code").click();
  assert.ok((await text(page, "#export-text")).startsWith("Add a Dentelle ribbon of light behind this site's whole page."));
  assert.deepEqual(errors, []);
});

test("a link with block=page opens the Page preview", async (t) => {
  const edited = { ...blueHour, threads: 90 };
  const { page, errors, origin } = await open(t, { path: `/dentelle#code=${toCode(edited)}&block=page` });
  assert.equal(await pressed(blockButton(page, "page")), "true");
  assert.equal(await pressed(blockButton(page, "header")), "false");
  assert.equal(await page.locator(PAGE).isVisible(), true);
  assert.equal(await page.locator(`${PAGE} .block canvas`).count(), 1);
  assert.equal(await text(page, "#count"), "90 threads");
  assert.equal(await page.evaluate(() => location.hash), "");

  // Open a code with a pasted Page link, from the Footer.
  await blockButton(page, "footer").click();
  await openExport(page);
  await page.locator("#import-text").fill(buildLink(origin, toCode(blueHour), "page"));
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.equal(await pressed(blockButton(page, "page")), "true");
  assert.equal(await text(page, "#count"), "56 threads");
  assert.deepEqual(errors, []);
});

test("a 0.6 link whose code holds attachment opens the same ribbon, without it", async (t) => {
  const { page, errors } = await open(t, { path: `/dentelle#code=${OLD_FIXED_CODE}&block=page` });
  assert.equal(await pressed(blockButton(page, "page")), "true");
  assert.equal(await page.locator("#shared .item").count(), 1, "opened as the shared setting");
  assert.equal(await text(page, "#count"), "56 threads");
  assert.equal(await page.locator(`${PAGE} .block`).evaluate((el) => getComputedStyle(el).position), "sticky");
  await openExport(page);
  assert.equal(await text(page, "#export-code"), "s1.e30", "exported again, the old key is gone");
  assert.deepEqual(errors, []);
});

test("an entry saved with Fixed in 0.6 still opens, unchanged", async (t) => {
  const { page, errors } = await open(t, {
    init: (code) => {
      const entry = { id: "old-fixed", name: "Fixed page", from: "blue-hour", code, free: ["#86a6dc", "#ffffff"] };
      localStorage.setItem("dentelle.playground.saved", JSON.stringify({ v: 1, entries: [entry] }));
    },
    initArg: OLD_FIXED_CODE,
  });
  assert.deepEqual(await page.locator("#saved .item .name").allTextContents(), ["Fixed page"]);
  await page.locator("#saved .item").first().click();
  assert.equal(await text(page, "#count"), "56 threads");
  assert.equal(await page.locator("#save").isDisabled(), true, "it reads as saved: nothing to save");
  await blockButton(page, "page").click();
  await ribbonDrawn(page);
  assert.deepEqual(errors, []);
});

test("the Page preview fits the window, from a wide desktop to a laptop", async (t) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1100, height: 700 }]) {
    const { page, errors } = await open(t, { viewport });
    await blockButton(page, "page").click();
    const at = await fits(page);
    const size = `${viewport.width} x ${viewport.height}`;
    assert.equal(at.inside, true, `the buttons and the frame fit across, at ${size}`);
    assert.equal(at.below, true, `the frame is under the buttons, at ${size}`);
    assert.ok(at.frameBottom <= at.innerHeight, `the frame ends at ${at.frameBottom} in a ${at.innerHeight} px window, at ${size}`);
    assert.equal(at.sideways, false, `no sideways scroll, at ${size}`);
    assert.deepEqual(errors, []);
  }
});

test("at 390 x 844, Page fits, and the mock page scrolls under its fixed layer", async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await blockButton(page, "page").click();
  const at = await fits(page);
  assert.equal(at.inside, true, "the buttons and the frame fit");
  assert.equal(at.sideways, false, "no sideways scroll");
  await scrollMock(page, 2);
  const { frame, layer, heroBottom } = await boxes(page);
  near(layer.top, frame.top, "the fixed layer stays");
  assert.ok(heroBottom <= frame.top, "the content scrolled");
  assert.deepEqual(errors, []);
});
