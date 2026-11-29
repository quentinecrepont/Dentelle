import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, openPlayground, closeAll } from "./browser.mjs";

let browser;
before(async () => {
  browser = await launch();
});
after(closeAll);

async function open(t, options) {
  const opened = await openPlayground(browser, options);
  t.after(() => opened.context.close());
  return opened;
}

const header = (page, label) => page.locator("#sections > .item", { hasText: label });

/** Height and inert flag of the body a header controls. */
function bodyState(page, label) {
  return page.evaluate((text) => {
    const head = [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === text);
    const body = document.getElementById(head.getAttribute("aria-controls"));
    return { height: body.getBoundingClientRect().height, inert: body.inert, expanded: head.getAttribute("aria-expanded") };
  }, label);
}

const LABELS = ["Shape", "Motion", "3D position", "Lens", "Color and light", "Blur and grain"];

async function settled(page, label, open) {
  await page.waitForFunction(({ text, open }) => {
    const head = [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === text);
    const body = document.getElementById(head.getAttribute("aria-controls"));
    const h = body.getBoundingClientRect().height;
    return open ? h > 20 && body.getAnimations().length === 0 : h === 0 && body.getAnimations().length === 0;
  }, { text: label, open });
}

test("at load Shape is open and every other body is closed and inert", async (t) => {
  const { page } = await open(t);
  for (const label of LABELS) {
    const s = await bodyState(page, label);
    if (label === "Shape") {
      assert.ok(s.height > 20);
      assert.equal(s.inert, false);
      assert.equal(s.expanded, "true");
    } else {
      assert.equal(s.height, 0, label);
      assert.equal(s.inert, true, label);
      assert.equal(s.expanded, "false", label);
    }
  }
});

test("opening Motion slides it open and Shape closed, and Tab never enters Shape", async (t) => {
  const { page } = await open(t);
  // SwiftShader starves the compositor, so frames can be seconds apart and a
  // sampled height jumps from 0 to final. Instead, take the transition the click
  // started, pin its clock at 100 ms, and read the layout it produces there.
  const mid = await page.evaluate(() => {
    const body = document.getElementById("section-mouvement");
    [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === "Motion").click();
    body.getBoundingClientRect();
    const transition = body.getAnimations().find((a) => a.transitionProperty === "grid-template-rows");
    if (!transition) return null;
    transition.pause();
    transition.currentTime = 100;
    const height = body.getBoundingClientRect().height;
    const duration = transition.effect.getComputedTiming().duration;
    transition.play();
    return { height, duration };
  });
  assert.ok(mid, "the click started a grid-template-rows transition");
  assert.equal(mid.duration, 250);
  await settled(page, "Motion", true);
  const finalHeight = (await bodyState(page, "Motion")).height;
  assert.ok(finalHeight > 20);
  assert.ok(mid.height > 0 && mid.height < finalHeight, `height at 100 ms: ${mid.height} of ${finalHeight}`);
  await settled(page, "Shape", false);
  const shape = await bodyState(page, "Shape");
  assert.equal(shape.height, 0);
  assert.equal(shape.inert, true);
  assert.equal((await bodyState(page, "Motion")).height, finalHeight);

  await header(page, "Motion").focus();
  await page.keyboard.press("Tab");
  const where = await page.evaluate(() => {
    const a = document.activeElement;
    return { inMotion: !!a.closest("#section-mouvement"), inShape: !!a.closest("#section-forme") };
  });
  assert.equal(where.inMotion, true);
  assert.equal(where.inShape, false);
});

test("with reduced motion the body is at its final height 30 ms after the click", async (t) => {
  const { page } = await open(t, { reducedMotion: true });
  await header(page, "Motion").click();
  await page.waitForTimeout(30);
  const s = await bodyState(page, "Motion");
  assert.ok(s.height > 20, `height ${s.height}`);
  assert.equal(s.inert, false);
  assert.equal((await bodyState(page, "Shape")).height, 0);
});

test("on a phone, opening a lower category keeps its header under the sticky preview", async (t) => {
  const { page } = await open(t, { viewport: { width: 390, height: 844 } });
  const geometry = () => page.evaluate(() => {
    const head = [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === "Color and light");
    return { headTop: head.getBoundingClientRect().top, stageBottom: document.querySelector(".stage").getBoundingClientRect().bottom };
  });
  // Scroll so the Shape header sits just under the sticky preview.
  await page.evaluate(() => {
    const shape = [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === "Shape");
    const stage = document.querySelector(".stage").getBoundingClientRect().bottom;
    window.scrollBy(0, shape.getBoundingClientRect().top - stage);
  });
  await header(page, "Color and light").click();
  await settled(page, "Color and light", true);
  await page.waitForFunction(() => {
    const head = [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === "Color and light");
    return head.getBoundingClientRect().top >= document.querySelector(".stage").getBoundingClientRect().bottom - 1;
  });
  const g = await geometry();
  assert.ok(g.headTop >= g.stageBottom - 1, `header top ${g.headTop} vs preview bottom ${g.stageBottom}`);
});

test("a cancelled open never scrolls later: Motion then Lens at once, then Lens closed", async (t) => {
  const { page } = await open(t, { viewport: { width: 390, height: 844 } });
  const scrollY = () => page.evaluate(() => window.scrollY);
  const click = (label) => page.evaluate((text) => {
    [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === text).click();
  }, label);
  await page.evaluate(() => {
    const shape = [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === "Shape");
    window.scrollBy(0, shape.getBoundingClientRect().top - document.querySelector(".stage").getBoundingClientRect().bottom);
  });
  // Same task: Lens replaces Motion before Motion's slide can end.
  await page.evaluate(() => {
    const heads = [...document.querySelectorAll("#sections > .item")];
    heads.find((h) => h.textContent.trim() === "Motion").click();
    heads.find((h) => h.textContent.trim() === "Lens").click();
  });
  await settled(page, "Lens", true);
  await settled(page, "Motion", false);
  await page.waitForFunction(() => {
    const head = [...document.querySelectorAll("#sections > .item")].find((h) => h.textContent.trim() === "Lens");
    return head.getBoundingClientRect().top >= document.querySelector(".stage").getBoundingClientRect().bottom - 1;
  });
  assert.equal((await bodyState(page, "Motion")).inert, true);
  const before = await scrollY();
  await click("Lens");
  await settled(page, "Lens", false);
  // Let any stray reveal run (it would be a microtask after the close settles).
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(await scrollY(), before, "closing Lens did not scroll the page");
});
