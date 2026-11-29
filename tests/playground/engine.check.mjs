import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, openPlayground, luminanceSpread, closeAll } from "./browser.mjs";

let browser;
before(async () => {
  browser = await launch();
});
after(closeAll);

/**
 * Opens the playground in a fresh context, closed when the test ends: one
 * browser shares one GPU process, and a page left drawing slows the next.
 */
async function open(t, options) {
  const opened = await openPlayground(browser, options);
  t.after(() => opened.context.close());
  return opened;
}

/** Sets a slider or a color the way a drag or a pick does: a new value, then an input event. */
async function setValue(page, label, value) {
  await page.getByLabel(label, { exact: true }).evaluate((input, next) => {
    input.value = String(next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

const text = (page, selector) => page.locator(selector).textContent();

/** Waits until the ribbon of the active block has drawn its first frame. */
async function ribbonDrawn(page) {
  await page.waitForFunction(() => document.querySelector(".ctx.active .block canvas")?.width > 0);
}

/** The ribbon's own canvas: the spread of its luminance (0 to 255), and a signature of its pixels. */
function canvasStats(page) {
  return page.locator(".ctx.active .block canvas").evaluate((canvas) => {
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    const n = data.length / 4;
    let sum = 0, sumSq = 0, signature = 0;
    for (let i = 0; i < data.length; i += 4) {
      const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += y;
      sumSq += y * y;
      signature = (signature * 31 + data[i] + 7 * data[i + 1] + 13 * data[i + 2]) % 1000000007;
    }
    const mean = sum / n;
    return { spread: Math.sqrt(Math.max(0, sumSq / n - mean * mean)), signature };
  });
}

/** Waits until the ribbon of the active block shows a second, different frame. */
async function ribbonMoving(page) {
  await ribbonDrawn(page);
  const { signature } = await canvasStats(page);
  const deadline = Date.now() + 30000;
  while ((await canvasStats(page)).signature === signature) {
    if (Date.now() > deadline) throw new Error("the ribbon does not move");
    await page.waitForTimeout(100);
  }
}

test("one ribbon, from the library, on the selected block", async (t) => {
  const { page, errors } = await open(t);
  assert.deepEqual(errors, []);
  assert.equal(await page.locator("canvas").count(), 1);
  assert.equal(await page.locator('.ctx[data-ctx="header"] .block canvas').count(), 1);

  for (const block of ["header", "section", "footer"]) {
    await page.locator(`.blocks button[data-block="${block}"]`).click();
    assert.equal(await page.locator("canvas").count(), 1, `one canvas on ${block}`);
    assert.equal(await page.locator(`.ctx[data-ctx="${block}"] .block canvas`).count(), 1, `the canvas is in ${block}`);
    await ribbonDrawn(page);
    assert.ok((await luminanceSpread(page, ".page")) > 2, `the page shows something on ${block}`);
    assert.ok((await canvasStats(page)).spread > 2, `the ribbon is not blank on ${block}`);
  }
  assert.deepEqual(errors, []);
});

test("the panel drives the library's settings", async (t) => {
  const { page, errors } = await open(t);
  await setValue(page, "Number of threads", 90);
  assert.equal(await text(page, "#count"), "90 threads, Blue Hour");

  await page.locator('[data-preset="nacreous-cloud"]').click();
  assert.equal(await page.locator("#page").getAttribute("data-theme"), "light");

  await page.locator('[data-preset="blue-hour"]').click();
  assert.equal(await page.locator("#page").getAttribute("data-theme"), "dark");
  const edges = ["Color of one edge", "Color of the other edge"];
  const muted = () => Promise.all(edges.map((label) =>
    page.getByLabel(label, { exact: true }).evaluate((input) => input.closest(".field").classList.contains("muted"))));
  await page.getByRole("button", { name: "Color and light" }).click();
  const colors = page.getByRole("group", { name: "Colors" });
  await colors.getByRole("button", { name: "Afterglow" }).click();
  assert.deepEqual(await muted(), [true, true]);
  await colors.getByRole("button", { name: "Free" }).click();
  assert.deepEqual(await muted(), [false, false]);
  const edgeValues = () => Promise.all(edges.map((label) => page.getByLabel(label, { exact: true }).inputValue()));
  assert.deepEqual(await edgeValues(), ["#86a6dc", "#ffffff"]);

  // A dimmed edge color changed on Afterglow is remembered, and Afterglow stays.
  const pressed = (name) => colors.getByRole("button", { name }).getAttribute("aria-pressed");
  await colors.getByRole("button", { name: "Afterglow" }).click();
  await setValue(page, "Color of the other edge", "#123456");
  assert.equal(await pressed("Afterglow"), "true");
  assert.deepEqual(await muted(), [true, true]);
  await colors.getByRole("button", { name: "Free" }).click();
  assert.deepEqual(await edgeValues(), ["#86a6dc", "#123456"]);
  assert.deepEqual(await muted(), [false, false]);
  assert.deepEqual(errors, []);
});

test("the meter shows the frame rate, Paused and Still", async (t) => {
  const { page, errors } = await open(t);
  // The 3 s start once the ribbon moves: on SwiftShader, its first frames
  // alone can hold the page for several seconds.
  await ribbonMoving(page);
  await page.waitForFunction(() => /^\d+ fps$/.test(document.getElementById("fps").textContent), null, { timeout: 3000 });

  await page.locator("#pause").click();
  assert.equal(await text(page, "#pause"), "Play");
  await page.waitForFunction(() => document.getElementById("fps").textContent === "Paused", null, { timeout: 1500 });

  for (const label of ["Speed", "Iridescence", "Grain"]) await setValue(page, label, 0);
  await page.locator("#pause").click();
  assert.equal(await text(page, "#pause"), "Pause");
  await page.waitForFunction(() => document.getElementById("fps").textContent === "Still", null, { timeout: 1500 });
  assert.deepEqual(errors, []);
});

test("with reduced motion, the ribbon starts paused", async (t) => {
  const { page, errors } = await open(t, { reducedMotion: true });
  assert.equal(await text(page, "#pause"), "Play");
  assert.equal(await text(page, "#fps"), "Paused");
  assert.deepEqual(errors, []);
});

test("Reset and the device line", async (t) => {
  const { page, errors } = await open(t);
  await setValue(page, "Number of threads", 90);
  await page.locator("#reset").click();
  assert.equal(await page.getByLabel("Number of threads", { exact: true }).inputValue(), "56");
  assert.equal(await text(page, "#count"), "56 threads, Blue Hour");
  assert.match(await text(page, "#device"), /^Screen ×\d\.\d\d · .+/);
  assert.deepEqual(errors, []);
});
