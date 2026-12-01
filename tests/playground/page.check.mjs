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
const fixed = { ...blueHour, attachment: "fixed" };

/**
 * Opens the playground in a fresh context (a clean localStorage), closed when
 * the test ends. The ribbon starts paused (reduced motion), which leaves
 * SwiftShader's time to the page.
 */
async function open(t, { path, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  const opened = await openPlayground(browser, { context, path });
  return { ...opened, origin: new URL(opened.page.url()).origin };
}

const text = (page, selector) => page.locator(selector).textContent();
const pressed = (locator) => locator.getAttribute("aria-pressed");
const blockButton = (page, id) => page.locator(`.blocks button[data-block="${id}"]`);
const preset = (page, id) => page.locator(`[data-preset="${id}"]`);
const choiceShown = (page) => page.locator("#attachment").isVisible();
const choice = (page, name) => page.getByRole("group", { name: "Page background" }).getByRole("button", { name, exact: true });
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

test("the Background choice shows only with Page, and is the selected entry's setting", async (t) => {
  const { page, errors } = await open(t);
  assert.equal(await choiceShown(page), false);
  await blockButton(page, "page").click();
  assert.equal(await choiceShown(page), true);
  assert.equal(await pressed(choice(page, "Scrolls with the page")), "true");
  assert.equal(await pressed(choice(page, "Fixed")), "false");
  assert.equal(await page.locator(`${PAGE} .block`).evaluate((el) => getComputedStyle(el).position), "relative");

  await choice(page, "Fixed").click();
  assert.equal(await pressed(choice(page, "Fixed")), "true");
  assert.equal(await pressed(choice(page, "Scrolls with the page")), "false");
  assert.equal(await page.locator(`${PAGE} .block`).evaluate((el) => getComputedStyle(el).position), "sticky");
  // An entry changed: Save now saves something.
  assert.equal(await page.locator("#save").isDisabled(), false);

  for (const id of ["header", "section", "footer"]) {
    await blockButton(page, id).click();
    assert.equal(await choiceShown(page), false, `no Background on ${id}`);
  }
  await blockButton(page, "page").click();
  assert.equal(await pressed(choice(page, "Fixed")), "true");

  // Each entry has its own; Blue Hour keeps its change for the visit, and Reset takes it back.
  await preset(page, "afterglow").click();
  assert.equal(await pressed(choice(page, "Scrolls with the page")), "true");
  await preset(page, "blue-hour").click();
  assert.equal(await pressed(choice(page, "Fixed")), "true");
  await page.locator("#reset").click();
  assert.equal(await pressed(choice(page, "Scrolls with the page")), "true");

  // Saved like any setting.
  await choice(page, "Fixed").click();
  await page.locator("#save").click();
  await page.locator("#saved input.rename").waitFor();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#save").isDisabled(), true);
  await page.reload();
  await page.locator("#saved .item").first().click();
  await blockButton(page, "page").click();
  assert.equal(await pressed(choice(page, "Fixed")), "true");
  assert.deepEqual(errors, []);
});

test("Scrolls with the page: the layer leaves with the content", async (t) => {
  const { page, errors } = await open(t);
  await blockButton(page, "page").click();
  await ribbonDrawn(page);
  await scrollMock(page, 2);
  const scrolled = await boxes(page);
  assert.ok(scrolled.layer.bottom <= scrolled.frame.top, `the layer is out of view: ${scrolled.layer.bottom} over ${scrolled.frame.top}`);
  assert.ok(scrolled.heroBottom <= scrolled.frame.top, "the content scrolled too");

  await scrollMock(page, 0);
  const back = await boxes(page);
  near(back.layer.top, back.frame.top, "back at the top");
  assert.deepEqual(errors, []);
});

test("Fixed: the layer stays behind while the content scrolls over it", async (t) => {
  const { page, errors } = await open(t);
  await blockButton(page, "page").click();
  await choice(page, "Fixed").click();
  await ribbonDrawn(page);
  for (const screens of [1, 2, 9]) {
    await scrollMock(page, screens);
    const { frame, layer, heroBottom } = await boxes(page);
    near(layer.top, frame.top, `the layer stays at the top, ${screens} screens down`);
    near(layer.bottom, frame.bottom, `the layer fills the frame, ${screens} screens down`);
    assert.ok(heroBottom <= frame.top, `the content scrolled, ${screens} screens down`);
  }
  assert.ok((await canvasSpread(page)) > 2, "the ribbon still shows");

  // Back to Scrolls with the page, at the end of the page: the layer is gone.
  await choice(page, "Scrolls with the page").click();
  const { frame, layer } = await boxes(page);
  assert.ok(layer.bottom <= frame.top, "the layer went back to the top of the page");
  assert.deepEqual(errors, []);
});

test("Export with Page gives the <body> snippet, document.body and a block=page link", async (t) => {
  const { page, errors, origin } = await open(t);
  await blockButton(page, "page").click();
  await choice(page, "Fixed").click();
  await openExport(page);
  const html = await text(page, "#export-text");
  assert.equal(html, htmlSnippet(fixed, "page"));
  assert.ok(html.includes(`<body data-dentelle="${toCode(fixed)}" style="background-color: #121315">`));
  assert.ok(html.endsWith("</body>"));
  assert.equal(await text(page, "#export-link"), buildLink(origin, toCode(fixed), "page"));
  assert.equal(await text(page, "#export-code"), toCode(fixed));

  await tab(page, "npm").click();
  const npm = await text(page, "#export-text");
  assert.equal(npm, npmSnippet(fixed, "page", "blue-hour"));
  assert.ok(npm.includes("  target: document.body,\n"));
  assert.ok(npm.includes('  attachment: "fixed",\n'));
  await tab(page, "JSON").click();
  assert.equal(await page.locator("#export-json").inputValue(), jsonText(fixed));
  await tab(page, "Claude Code").click();
  assert.ok((await text(page, "#export-text")).startsWith("Add a Dentelle ribbon of light behind this site's whole page."));

  // Scrolls with the page is every starting point's own: npm leaves it out.
  await page.keyboard.press("Escape");
  await choice(page, "Scrolls with the page").click();
  await openExport(page);
  await tab(page, "npm").click();
  assert.equal(await text(page, "#export-text"), npmSnippet(blueHour, "page", "blue-hour"));
  assert.ok(!(await text(page, "#export-text")).includes("attachment"));
  assert.deepEqual(errors, []);
});

test("a link with block=page opens the Page preview, with its Background", async (t) => {
  const { page, errors, origin } = await open(t, { path: `/dentelle#code=${toCode(fixed)}&block=page` });
  assert.equal(await pressed(blockButton(page, "page")), "true");
  assert.equal(await pressed(blockButton(page, "header")), "false");
  assert.equal(await page.locator(PAGE).isVisible(), true);
  assert.equal(await page.locator(`${PAGE} .block canvas`).count(), 1);
  assert.equal(await choiceShown(page), true);
  assert.equal(await pressed(choice(page, "Fixed")), "true");
  assert.equal(await page.evaluate(() => location.hash), "");

  // Open a code with a pasted Page link, from the Footer.
  await blockButton(page, "footer").click();
  await openExport(page);
  await page.locator("#import-text").fill(buildLink(origin, toCode(blueHour), "page"));
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.equal(await pressed(blockButton(page, "page")), "true");
  assert.equal(await pressed(choice(page, "Scrolls with the page")), "true");
  assert.deepEqual(errors, []);
});

test("at 390 x 844, Page and its Background fit, and the mock page scrolls", async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await blockButton(page, "page").click();
  assert.equal(await choiceShown(page), true);
  const fits = await page.evaluate(() => {
    const boxes = [".blocks", "#attachment", ".page"].map((s) => document.querySelector(s).getBoundingClientRect());
    return boxes.every((box) => box.left >= 0 && box.right <= innerWidth) && document.scrollingElement.scrollWidth <= innerWidth;
  });
  assert.equal(fits, true, "the buttons, the choice and the frame fit, with no sideways scroll");
  await choice(page, "Fixed").click();
  await scrollMock(page, 2);
  const { frame, layer, heroBottom } = await boxes(page);
  near(layer.top, frame.top, "the fixed layer stays");
  assert.ok(heroBottom <= frame.top, "the content scrolled");
  assert.deepEqual(errors, []);
});
