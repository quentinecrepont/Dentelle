import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import * as dentelle from "../dist/index.js";
import { S1_BASE } from "../.test-dist/shortCode.js";
import { installFakeBrowser, ribbonCanvasOf } from "./fake-browser.mjs";

const { encodeSettings, ribbonPresets } = dentelle;

// The shared context lives as long as a ribbon uses it, so every test
// destroys its ribbons to start the next one on a clean page.
const created = [];
function createRibbon(options) {
  const ribbon = dentelle.createRibbon(options);
  created.push(ribbon);
  return ribbon;
}
afterEach(() => {
  for (const ribbon of created.splice(0)) ribbon.destroy();
});

const copies = (target) => ribbonCanvasOf(target).getContext("2d").copies;

test("draws an animated ribbon in its block", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  createRibbon({ target });
  browser.advance(1000);
  assert.ok(copies(target) >= 30);
});

test("puts the canvas behind the block content", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  createRibbon({ target });
  const canvas = target.children[0];
  assert.equal(canvas, ribbonCanvasOf(target));
  assert.equal(canvas.style.zIndex, "-1");
  assert.equal(canvas.style.pointerEvents, "none");
  assert.equal(target.style.isolation, "isolate");
  assert.equal(target.style.position, "relative");
});

test("several ribbons share one WebGL context", () => {
  const browser = installFakeBrowser();
  for (let i = 0; i < 3; i++) createRibbon({ target: browser.createTarget() });
  assert.equal(browser.webglContexts, 1);
});

test("the context goes away with the last ribbon", () => {
  const browser = installFakeBrowser();
  const ribbons = [0, 1, 2].map(() => createRibbon({ target: browser.createTarget() }));
  ribbons[0].destroy();
  ribbons[1].destroy();
  assert.equal(browser.canvases[0].gl.lost, false);
  ribbons[2].destroy();
  assert.equal(browser.canvases[0].gl.lost, true);
  createRibbon({ target: browser.createTarget() });
  assert.equal(browser.webglContexts, 2);
});

test("starts drawing once a zero-size target gets a size", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  target.clientHeight = 0;
  createRibbon({ target });
  browser.advance(500);
  assert.equal(copies(target), 0);
  target.clientHeight = 300;
  browser.advance(200);
  assert.ok(copies(target) >= 1);
});

test("pauses off screen and in hidden tabs", () => {
  const browser = installFakeBrowser();
  createRibbon({ target: browser.createTarget() });
  browser.advance(100);
  browser.setHidden(true);
  assert.equal(browser.pendingFrames(), 0);
  browser.setHidden(false);
  assert.equal(browser.pendingFrames(), 1);
});

test("pauses when the block leaves the screen", () => {
  const browser = installFakeBrowser();
  let notify;
  globalThis.IntersectionObserver = class {
    constructor(callback) { notify = callback; }
    observe() {}
    disconnect() {}
  };
  try {
    createRibbon({ target: browser.createTarget() });
    notify([{ isIntersecting: false }]);
    assert.equal(browser.pendingFrames(), 0);
    notify([{ isIntersecting: true }]);
    assert.equal(browser.pendingFrames(), 1);
  } finally {
    delete globalThis.IntersectionObserver;
  }
});

test("pause and play", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  browser.advance(100);
  ribbon.pause();
  assert.equal(browser.pendingFrames(), 0);
  ribbon.play();
  assert.equal(browser.pendingFrames(), 1);
});

test("reduced motion draws one still frame", () => {
  const browser = installFakeBrowser();
  browser.setReducedMotion(true);
  const target = browser.createTarget();
  createRibbon({ target });
  browser.advance(1000);
  assert.equal(copies(target), 1);
  assert.equal(browser.pendingFrames(), 0);

  const other = browser.createTarget();
  createRibbon({ target: other, respectReducedMotion: false });
  browser.advance(1000);
  assert.ok(copies(other) > 1);
});

test("update re-renders and validates", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  ribbon.update({ twist: 2 });
  assert.equal(ribbon.getSettings().twist, 2);
  assert.throws(() => ribbon.update({ background: "red" }), TypeError);
  assert.equal(ribbon.getSettings().twist, 2);
  ribbon.update({ preset: "afterglow" });
  assert.equal(ribbon.getSettings().curvature, 0.25);
  ribbon.update({ preset: "afterglow", twist: 1.5 });
  assert.equal(ribbon.getSettings().twist, 1.5);
});

test("update re-renders a paused ribbon", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  ribbon.pause();
  const before = copies(target);
  ribbon.update({ twist: 2 });
  assert.equal(copies(target), before + 1);
  assert.equal(browser.pendingFrames(), 0);
});

test("accepts a short code as preset", () => {
  const browser = installFakeBrowser();
  const code = encodeSettings(ribbonPresets.afterglow);
  const ribbon = createRibbon({ target: browser.createTarget(), preset: code });
  assert.deepEqual(ribbon.getSettings(), ribbonPresets.afterglow);
});

test("falls back to CSS without WebGL2", () => {
  const browser = installFakeBrowser();
  browser.setWebGL2Available(false);
  const target = browser.createTarget();
  target.style.backgroundColor = "white";
  const ribbon = createRibbon({ target });
  assert.equal(ribbonCanvasOf(target), undefined);
  assert.notEqual(target.style.backgroundImage, "");
  assert.equal(ribbon.getMetrics().renderer, "css");
  assert.equal(browser.pendingFrames(), 0);
  ribbon.destroy();
  assert.equal(target.style.backgroundImage, "");
  assert.equal(target.style.backgroundColor, "white");
});

test("falls back to CSS when the shaders do not compile, and frees the surface", () => {
  const browser = installFakeBrowser();
  const create = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = create(tag);
    if (tag === "canvas") element.gl.getShaderParameter = () => false;
    return element;
  };
  const ribbon = createRibbon({ target: browser.createTarget() });
  assert.equal(ribbon.getMetrics().renderer, "css");
  assert.equal(browser.canvases[0].gl.lost, true);
});

test("falls back to CSS when the GPU resources of the ribbon cannot be created", () => {
  const browser = installFakeBrowser();
  const create = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = create(tag);
    if (tag === "canvas") {
      // Programs build, then the ribbon's own textures fail.
      const createTexture = () => null;
      element.gl.createTexture = createTexture;
    }
    return element;
  };
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  assert.equal(ribbon.getMetrics().renderer, "css");
  assert.equal(browser.canvases[0].gl.lost, true);
  assert.equal(ribbonCanvasOf(target), undefined);
});

test("every ribbon recovers after a context restore", () => {
  const browser = installFakeBrowser();
  const targets = [browser.createTarget(), browser.createTarget()];
  for (const target of targets) createRibbon({ target });
  browser.advance(200);
  browser.canvases[0].dispatch("webglcontextlost");
  assert.equal(browser.pendingFrames(), 0);
  const before = targets.map(copies);
  browser.advance(200);
  assert.deepEqual(targets.map(copies), before);
  browser.canvases[0].dispatch("webglcontextrestored");
  browser.advance(500);
  targets.forEach((target, i) => assert.ok(copies(target) > before[i]));
});

test("a ribbon created during a context loss recovers with the others", () => {
  const browser = installFakeBrowser();
  const first = browser.createTarget();
  createRibbon({ target: first });
  const gl = browser.canvases[0].gl;
  gl.lost = true;
  browser.canvases[0].dispatch("webglcontextlost");
  const late = browser.createTarget();
  const ribbon = createRibbon({ target: late });
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
  browser.advance(200);
  assert.equal(copies(late), 0);
  assert.notEqual(late.style.backgroundImage, "", "the CSS fallback stands in until the first image");
  gl.lost = false;
  browser.canvases[0].dispatch("webglcontextrestored");
  browser.advance(300);
  assert.ok(copies(late) > 0);
  assert.ok(copies(first) > 0);
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
  assert.equal(late.style.backgroundImage, "");
});

test("ribbons fall back to CSS when a restore cannot rebuild the programs", () => {
  const browser = installFakeBrowser();
  const targets = [browser.createTarget(), browser.createTarget()];
  const ribbons = targets.map((target) => createRibbon({ target }));
  const gl = browser.canvases[0].gl;
  browser.canvases[0].dispatch("webglcontextlost");
  gl.failSetup = true;
  browser.canvases[0].dispatch("webglcontextrestored");
  for (const [i, ribbon] of ribbons.entries()) {
    assert.equal(ribbon.getMetrics().renderer, "css");
    assert.equal(ribbonCanvasOf(targets[i]), undefined);
    assert.notEqual(targets[i].style.backgroundImage, "");
  }
  assert.equal(browser.pendingFrames(), 0);
  // Every holder released the dead surface, so a new ribbon gets a fresh one.
  const next = createRibbon({ target: browser.createTarget() });
  assert.equal(next.getMetrics().renderer, "webgl2");
  assert.equal(browser.webglContexts, 2);
});

test("destroy is idempotent and update after destroy does nothing", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  browser.advance(100);
  const canvas = ribbonCanvasOf(target);
  ribbon.destroy();
  assert.doesNotThrow(() => ribbon.destroy());
  assert.doesNotThrow(() => ribbon.update({ twist: 1 }));
  ribbon.play();
  ribbon.pause();
  const before = canvas.getContext("2d").copies;
  browser.advance(500);
  assert.equal(canvas.getContext("2d").copies, before);
  assert.equal(browser.pendingFrames(), 0);
  assert.equal(ribbonCanvasOf(target), undefined);
  assert.equal(target.style.isolation, "");
  assert.equal(target.style.position, "");
});

test("reports metrics", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  assert.equal(ribbon.getMetrics().fps, 0);
  browser.advance(2000);
  const metrics = ribbon.getMetrics();
  assert.equal(metrics.renderer, "webgl2");
  assert.equal(metrics.qualityLevel, 0);
  assert.ok(metrics.fps > 50 && metrics.fps < 70, String(metrics.fps));
});

test("auto quality steps down on slow frames", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget(), quality: "auto" });
  // 30 frames per second at level 0, 60 below it. One second that slow is
  // very poor: the probe helps, and level 0 steps down two levels.
  browser.advance(2200, () => (ribbon.getMetrics().qualityLevel === 0 ? 1000 / 30 : 1000 / 60));
  assert.equal(ribbon.getMetrics().qualityLevel, 2);
});

test("auto quality stays at the top on steady 60 Hz frames", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  browser.advance(4000);
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
});

test("fixed quality never moves", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget(), quality: "medium" });
  assert.equal(ribbon.getMetrics().qualityLevel, 2);
  browser.advance(2200, 1000 / 30);
  assert.equal(ribbon.getMetrics().qualityLevel, 2);
});

test("the thread segment count follows the level", () => {
  const browser = installFakeBrowser();
  createRibbon({ target: browser.createTarget(), quality: "low" });
  browser.advance(100);
  assert.equal(browser.canvases[0].gl.lastInstanced.count, 2 * (360 + 1));
});

test("pausing interrupts quality sampling", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  // Two slow half-second bursts never add up to a full sample across a pause.
  for (let i = 0; i < 4; i++) {
    browser.advance(900, 1000 / 30);
    ribbon.pause();
    ribbon.play();
  }
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
});

test("update switches the quality mode at once", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget(), quality: "low" });
  ribbon.update({ quality: "high" });
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
  ribbon.update({ quality: "medium" });
  assert.equal(ribbon.getMetrics().qualityLevel, 2);
  ribbon.update({ quality: "auto" });
  assert.equal(ribbon.getMetrics().qualityLevel, 2);
  browser.advance(200);
  ribbon.update({ quality: "low" });
  assert.equal(ribbon.getMetrics().qualityLevel, 3);
});

test("rejects an unknown quality before touching the page", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  assert.throws(() => dentelle.createRibbon({ target, quality: "ultra" }), /^TypeError: dentelle: /);
  assert.equal(target.children.length, 0);
  const ribbon = createRibbon({ target });
  assert.throws(() => ribbon.update({ quality: "ultra" }), /^TypeError: dentelle: /);
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
});

/**
 * Runs a slow auto session until a probe is in flight (level 3, from level 0):
 * one second at 30 frames per second is very poor and starts it.
 */
function startProbe(target, browser) {
  const ribbon = createRibbon({ target });
  browser.advance(1400, 1000 / 30);
  assert.equal(ribbon.getMetrics().qualityLevel, 3, "precondition: a probe is running");
  return ribbon;
}

const TOP_COUNT = 2 * (720 + 1);

test("a probe cut short by pause returns to its level and redraws the block", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const ribbon = startProbe(target, browser);
  const before = copies(target);
  ribbon.pause();
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
  assert.ok(copies(target) > before);
  assert.equal(browser.canvases[0].gl.lastInstanced.count, TOP_COUNT);
});

test("update to auto during a probe does not keep the probe level", () => {
  const browser = installFakeBrowser();
  const ribbon = startProbe(browser.createTarget(), browser);
  ribbon.update({ quality: "auto" });
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
});

test("update to auto keeps the learned frame cadence", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  // 30 Hz display: the probe does not help, so 30 Hz becomes the baseline at level 0.
  browser.advance(4400, 1000 / 30);
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
  ribbon.update({ quality: "auto" });
  browser.advance(2400, 1000 / 30);
  assert.equal(ribbon.getMetrics().qualityLevel, 0, "no new probe cycle");
});

for (const [name, stop] of [
  ["hidden tab", (browser) => browser.setHidden(true)],
  ["destroy", (browser, ribbon) => ribbon.destroy()],
  ["context loss", (browser) => browser.canvases[0].dispatch("webglcontextlost")],
]) {
  test(`a probe cut short by ${name} returns to its level`, () => {
    const browser = installFakeBrowser();
    const ribbon = startProbe(browser.createTarget(), browser);
    stop(browser, ribbon);
    assert.equal(ribbon.getMetrics().qualityLevel, 0);
  });
}

test("a probe cut short by leaving the screen returns to its level", () => {
  const browser = installFakeBrowser();
  let notify;
  globalThis.IntersectionObserver = class {
    constructor(callback) { notify = callback; }
    observe() {}
    disconnect() {}
  };
  try {
    const ribbon = startProbe(browser.createTarget(), browser);
    notify([{ isIntersecting: false }]);
    assert.equal(ribbon.getMetrics().qualityLevel, 0);
  } finally {
    delete globalThis.IntersectionObserver;
  }
});

test("a probe cut short by reduced motion returns to its level", () => {
  const browser = installFakeBrowser();
  const listeners = [];
  const query = {
    matches: false,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: (type, listener) => listeners.push(listener),
    removeEventListener() {},
  };
  globalThis.matchMedia = () => query;
  const ribbon = startProbe(browser.createTarget(), browser);
  query.matches = true;
  for (const listener of listeners) listener();
  assert.equal(ribbon.getMetrics().qualityLevel, 0);
});

test("rejects a target that is not an element, before touching the page", () => {
  const browser = installFakeBrowser();
  for (const [target, got] of [[null, "null"], [".hero", 'string ".hero"'], [42, "number"], [{}, "object"]]) {
    assert.throws(
      () => createRibbon({ target }),
      (error) => error instanceof TypeError && error.message === `dentelle: "target" must be an element (got ${got})`,
    );
  }
  assert.equal(browser.document.body.children.length, 0);
  assert.equal(browser.document.body.style.isolation, "");
  assert.equal(browser.webglContexts, 0);
});

test("rejects a preset that is not a string", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const message = /^TypeError: dentelle: "preset" must be a preset name or a short code \(got number\)$/;
  assert.throws(() => createRibbon({ target, preset: 42 }), message);
  assert.equal(target.children.length, 0);
  const ribbon = createRibbon({ target });
  assert.throws(() => ribbon.update({ preset: 42 }), message);
});

test("a short code is read against the frozen s1 base", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget(), preset: "s1.eyJ0aHJlYWRzIjo5MH0" });
  // A code made by 0.1 has none of the options added since: they keep their defaults.
  assert.deepEqual(ribbon.getSettings(), {
    ...S1_BASE, ribbonLength: 3, endFade: 0.24, focusRange: 0, colorMix: 0, attachment: "scroll", threads: 90,
  });
});

test("length, end fade and sharp zone are clamped and checked like the other numbers", () => {
  const browser = installFakeBrowser();
  const settings = createRibbon({ target: browser.createTarget(), ribbonLength: 9, endFade: -1, focusRange: 2 }).getSettings();
  assert.equal(settings.ribbonLength, 3);
  assert.equal(settings.endFade, 0);
  assert.equal(settings.focusRange, 1);
  assert.equal(createRibbon({ target: browser.createTarget(), ribbonLength: 0.1 }).getSettings().ribbonLength, 0.3);
  const target = browser.createTarget();
  assert.throws(
    () => createRibbon({ target, endFade: "x" }),
    /^TypeError: dentelle: "endFade" must be a finite number \(x\)$/,
  );
  assert.equal(target.children.length, 0);
});

test("getSettings cannot be used to change the settings", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  const settings = ribbon.getSettings();
  assert.ok(Object.isFrozen(settings));
  assert.throws(() => { settings.twist = NaN; }, TypeError);
  assert.equal(ribbon.getSettings().twist, ribbonPresets["blue-hour"].twist);
});

/** A block of `width` × `height` CSS pixels, drawn once at high quality. */
function renderBlock(browser, width, height) {
  const target = browser.createTarget();
  target.clientWidth = width;
  target.clientHeight = height;
  createRibbon({ target, quality: "high" });
  browser.advance(20);
  const surface = browser.canvases[0];
  const block = ribbonCanvasOf(target);
  const largest = Math.max(...surface.gl.allocations.map(([w, h]) => w * h));
  return { surface, gl: surface.gl, block, largest, copy: block.getContext("2d").lastCopy };
}

test("a block taller than the GPU allows is clamped, and the copy reads the rows rendered", () => {
  const browser = installFakeBrowser();
  browser.setGLLimits({ maxTextureSize: 2048, maxViewportDims: [4096, 4096], maxRenderbufferSize: 4096 });
  const { surface, gl, block, copy } = renderBlock(browser, 800, 9000);
  // Each side within the smallest limit, the block's shape kept.
  assert.equal(block.height, 2048);
  assert.equal(block.width, Math.floor((800 * 2048) / 9000));
  assert.ok(surface.width <= 2048 && surface.height <= 2048, `${surface.width}×${surface.height}`);
  for (const [w, h] of gl.allocations) assert.ok(w <= 2048 && h <= 2048, `texture ${w}×${h}`);
  for (const [, , w, h] of gl.viewports) assert.ok(w <= 2048 && h <= 2048, `viewport ${w}×${h}`);
  // The render sits at the bottom left of the drawing buffer, copied without scaling.
  assert.equal(copy[0], surface);
  assert.deepEqual(copy.slice(1), [
    0, gl.drawingBufferHeight - block.height, block.width, block.height,
    0, 0, block.width, block.height,
  ]);
});

test("a long page stays within the pixel budgets", () => {
  const browser = installFakeBrowser();
  browser.window.devicePixelRatio = 2;
  const { block, largest } = renderBlock(browser, 1440, 8000);
  assert.ok(block.width * block.height <= 2 * 3840 * 2160, `output ${block.width}×${block.height}`);
  assert.ok(largest <= 3840 * 2160, `largest render target ${largest} pixels`);
  assert.ok(Math.abs(block.width / block.height - 1440 / 8000) < 0.001);
});

test("typical blocks render at their full size, up to a 4K hero", () => {
  for (const [width, height, ratio, internal] of [
    [800, 450, 1, [800, 450]],
    [1440, 900, 2, [2160, 1350]],
    [1920, 1080, 2, [2880, 1620]],
    [3840, 2160, 1, [3840, 2160]],
  ]) {
    const browser = installFakeBrowser();
    browser.window.devicePixelRatio = ratio;
    const { gl, block, largest, copy } = renderBlock(browser, width, height);
    assert.deepEqual([block.width, block.height], [width * ratio, height * ratio]);
    assert.equal(largest, internal[0] * internal[1]);
    assert.deepEqual(copy.slice(1, 5), [0, gl.drawingBufferHeight - height * ratio, width * ratio, height * ratio]);
    for (const ribbon of created.splice(0)) ribbon.destroy();
  }
});

test("the lowest level draws a 3x screen at 2x", () => {
  for (const [quality, ratio] of [["low", 2], ["medium", 3]]) {
    const browser = installFakeBrowser();
    browser.window.devicePixelRatio = 3;
    const target = browser.createTarget();
    target.clientWidth = 440;
    target.clientHeight = 1600;
    createRibbon({ target, quality });
    browser.advance(20);
    const block = ribbonCanvasOf(target);
    assert.deepEqual([block.width, block.height], [440 * ratio, 1600 * ratio], quality);
    for (const ribbon of created.splice(0)) ribbon.destroy();
  }
});

test("auto quality tries a failing level again at most 3 times in a minute", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon({ target: browser.createTarget() });
  let returns = 0;
  let previous = ribbon.getMetrics().qualityLevel;
  browser.advance(60_000, () => {
    const level = ribbon.getMetrics().qualityLevel;
    if (level === 0 && previous !== 0) returns += 1;
    previous = level;
    // Level 0 is too slow for this device; every other level keeps up.
    return level === 0 ? 1000 / 30 : 1000 / 60;
  });
  assert.ok(returns >= 1 && returns <= 3, `level 0 tried again ${returns} times`);
});

test("asks for a context without depth or stencil buffers", () => {
  const browser = installFakeBrowser();
  createRibbon({ target: browser.createTarget() });
  const options = browser.canvases[0].contextOptions;
  assert.equal(options.depth, false);
  assert.equal(options.stencil, false);
});

test("asks for a premultiplied drawing buffer, which iOS copies at full speed", () => {
  // Measured on an iPhone 17 Pro Max: copying a 1320 × 4800 non-premultiplied
  // buffer into the block's canvas held 43 frames/s, a premultiplied one 60.
  const browser = installFakeBrowser();
  createRibbon({ target: browser.createTarget() });
  const options = browser.canvases[0].contextOptions;
  assert.notEqual(options.premultipliedAlpha, false);
});

for (const [name, hide] of [
  ["in a hidden tab", (browser) => {
    browser.setHidden(true);
    return () => browser.setHidden(false);
  }],
  ["off screen", (browser, screen) => {
    screen.show(false);
    return () => screen.show(true);
  }],
]) {
  test(`frees its render targets ${name}, and builds them again when it shows`, () => {
    const browser = installFakeBrowser();
    const screen = browser.useIntersectionObserver();
    const target = browser.createTarget();
    createRibbon({ target });
    browser.advance(100);
    const { gl } = browser.canvases[0];
    const live = gl.liveTextures;
    assert.ok(live > 0);
    const show = hide(browser, screen);
    assert.equal(gl.liveTextures, 0);
    const before = copies(target);
    show();
    browser.advance(100);
    assert.equal(gl.liveTextures, live);
    assert.ok(copies(target) > before);
  });
}

test("a still ribbon draws once, then only when something changes", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target, speed: 0 });
  browser.advance(1000);
  assert.equal(copies(target), 1);
  assert.equal(browser.pendingFrames(), 0);
  ribbon.update({ twist: 2 });
  assert.equal(copies(target), 2);
  browser.window.dispatch("resize");
  assert.equal(copies(target), 3);
  browser.advance(1000);
  assert.equal(copies(target), 3);
  // Grain and iridescence move on their own, even at speed 0.
  ribbon.update({ grain: 0.5 });
  browser.advance(1000);
  assert.ok(copies(target) > 30);
});

// 200, 210 and 280 Hz: three screen frames land just under 1/60 s, which the
// jitter slack let through at about 70 frames per second until the cap paid
// an early frame back on the next one.
for (const hz of [75, 90, 120, 144, 165, 200, 210, 240, 280, 360]) {
  test(`draws about 60 frames per second on a ${hz} Hz screen`, () => {
    const browser = installFakeBrowser();
    const target = browser.createTarget();
    const ribbon = createRibbon({ target });
    browser.advance(1000, 1000 / hz);
    const before = copies(target);
    browser.advance(2000, 1000 / hz);
    const perSecond = (copies(target) - before) / 2;
    assert.ok(perSecond >= 55 && perSecond <= 63, `${perSecond} frames per second`);
    assert.ok(Math.abs(ribbon.getMetrics().fps - perSecond) < 3, `fps ${ribbon.getMetrics().fps}`);
  });
}

test("draws every frame of a 65 Hz screen, so a near-60 Hz screen never stutters", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  createRibbon({ target });
  browser.advance(1000, 1000 / 65);
  const before = copies(target);
  browser.advance(2000, 1000 / 65);
  const perSecond = (copies(target) - before) / 2;
  assert.ok(perSecond >= 64, `${perSecond} frames per second`);
});

test("an early frame on a 70 Hz screen does not cost the next one", () => {
  // A frame 4.4 ms late, then one 1.3 ms early, then one on time. The early
  // one must not pass for a fast screen, or its debt skips the on-time frame.
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  createRibbon({ target });
  browser.advance(1000, 1000 / 70);
  const before = copies(target);
  const intervals = [18.67, 13, 1000 / 70];
  browser.advance(18.67 + 13 + 1000 / 70 - 0.01, () => intervals.shift());
  assert.equal(copies(target) - before, 3);
});

for (const hz of [90, 144, 210]) {
  test(`auto quality steps back up on a ${hz} Hz screen`, () => {
    const browser = installFakeBrowser();
    const ribbon = createRibbon({ target: browser.createTarget(), quality: "low" });
    ribbon.update({ quality: "auto" });
    browser.advance(20_000, 1000 / hz);
    assert.equal(ribbon.getMetrics().qualityLevel, 0);
  });
}

test("a zero-size block waits for its ResizeObserver instead of polling", () => {
  const browser = installFakeBrowser();
  const observer = browser.useResizeObserver();
  const target = browser.createTarget();
  target.clientHeight = 0;
  createRibbon({ target });
  browser.advance(500);
  assert.equal(browser.pendingFrames(), 0);
  assert.equal(copies(target), 0);
  target.clientHeight = 300;
  observer.resize();
  browser.advance(100);
  assert.ok(copies(target) >= 1);
});

test("a padding change redraws the block", () => {
  const browser = installFakeBrowser();
  const observer = browser.useResizeObserver();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  ribbon.pause();
  const before = copies(target);
  // More padding on a content-box block: the canvas (inset 0, the padding
  // box) grows, the content box does not.
  target.clientWidth += 40;
  observer.resizeBorderBox();
  assert.equal(copies(target), before + 1);
  assert.equal(ribbonCanvasOf(target).width, 840);
});

test("a border change on a border-box block redraws the block", () => {
  const browser = installFakeBrowser();
  const observer = browser.useResizeObserver();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  ribbon.pause();
  const before = copies(target);
  // A wider border on a border-box block: the border box keeps its size, the
  // padding box (the canvas) and the content box shrink.
  target.clientWidth -= 40;
  observer.resizeContentBox();
  assert.equal(copies(target), before + 1);
  assert.equal(ribbonCanvasOf(target).width, 760);
});

test("a resize that both boxes report redraws a paused block once", () => {
  const browser = installFakeBrowser();
  const observer = browser.useResizeObserver();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  ribbon.pause();
  const before = copies(target);
  target.clientWidth += 40;
  target.clientHeight += 40;
  observer.resize();
  assert.equal(copies(target), before + 1);
  assert.deepEqual([ribbonCanvasOf(target).width, ribbonCanvasOf(target).height], [840, 640]);
});

test("a block that collapses and comes back to its size starts again", () => {
  const browser = installFakeBrowser();
  const observer = browser.useResizeObserver();
  const target = browser.createTarget();
  createRibbon({ target });
  browser.advance(100);
  target.clientHeight = 0;
  observer.resize();
  browser.advance(100);
  assert.equal(browser.pendingFrames(), 0, "precondition: it waits for its ResizeObserver");
  target.clientHeight = 600;
  observer.resize();
  const before = copies(target);
  browser.advance(100);
  assert.ok(copies(target) > before);
});

/** Records every value of the time uniform, on the contexts created from now on. */
function recordTime() {
  const times = [];
  const create = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = create(tag);
    if (tag === "canvas") {
      element.gl.getUniformLocation = (program, name) => ({ name });
      element.gl.uniform1f = (location, value) => {
        if (location?.name === "uTime") times.push(value);
      };
    }
    return element;
  };
  return times;
}

test("after a context restore the animation goes on without a jump, and the frame rate starts again", () => {
  const browser = installFakeBrowser();
  const times = recordTime();
  const ribbon = createRibbon({ target: browser.createTarget() });
  browser.advance(2000);
  assert.ok(ribbon.getMetrics().fps > 50, "precondition: the ribbon runs");
  const [canvas] = browser.canvases;
  canvas.dispatch("webglcontextlost");
  assert.equal(ribbon.getMetrics().fps, 0, "nothing is drawn while the context is lost");
  browser.advance(5000);
  canvas.dispatch("webglcontextrestored");
  const last = times.at(-1);
  browser.advance(1000 / 60);
  const step = times.at(-1) - last;
  assert.ok(step <= 1 / 60 + 1e-9, `the first frame moved the animation by ${step} s`);
  browser.advance(500);
  assert.equal(ribbon.getMetrics().fps, 0, "no frame rate before a full second of frames");
  browser.advance(1000);
  const { fps } = ribbon.getMetrics();
  assert.ok(fps > 50 && fps < 70, `fps ${fps}`);
});

/** The textures that one ribbon holds once it draws, on a page where nothing goes wrong. */
function texturesOfOneRibbon() {
  const browser = installFakeBrowser();
  const ribbon = dentelle.createRibbon({ target: browser.createTarget() });
  browser.advance(100);
  const textures = browser.canvases[0].gl.liveTextures;
  ribbon.destroy();
  return textures;
}

test("a context lost during the first build shows the CSS fallback, then builds once on restore", () => {
  const textures = texturesOfOneRibbon();
  const browser = installFakeBrowser();
  const create = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = create(tag);
    if (tag === "canvas" && browser.canvases.length === 1) {
      // The programs build, then the context goes as the ribbon creates its first texture.
      const { gl } = element;
      gl.createTexture = () => {
        gl.lost = true;
        delete gl.createTexture;
        return null;
      };
    }
    return element;
  };
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  const [canvas] = browser.canvases;
  assert.equal(canvas.gl.lost, true, "precondition: the context went during the build");
  const waiting = target.style.backgroundImage;
  assert.notEqual(waiting, "", "the CSS fallback shows while the ribbon waits");
  ribbon.update({ preset: "afterglow" });
  assert.notEqual(target.style.backgroundImage, waiting, "the fallback follows the settings");
  browser.advance(200);

  canvas.dispatch("webglcontextlost");
  canvas.gl.lost = false;
  canvas.dispatch("webglcontextrestored");
  browser.advance(200);
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
  assert.equal(target.children.length, 1, "one canvas in the block");
  assert.ok(copies(target) > 0);
  assert.equal(canvas.gl.liveTextures, textures, "one renderer");
  assert.equal(target.style.backgroundImage, "", "the ribbon replaces the fallback");
  assert.equal(target.style.backgroundColor, "");
});

/** A page whose shared context goes as its first shader is created, while the programs build. */
function loseContextDuringProgramBuild() {
  const browser = installFakeBrowser();
  const create = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = create(tag);
    if (tag === "canvas" && browser.canvases.length === 1) {
      const { gl } = element;
      gl.createShader = () => {
        gl.lost = true;
        delete gl.createShader;
        return null;
      };
    }
    return element;
  };
  return browser;
}

test("a context lost while the shared programs build waits for the restore, then builds once", () => {
  const textures = texturesOfOneRibbon();
  const browser = loseContextDuringProgramBuild();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  const [canvas] = browser.canvases;
  assert.equal(canvas.gl.lost, true, "precondition: the context went during the program build");
  assert.equal(ribbon.getMetrics().renderer, "webgl2", "the ribbon waits for the restore");
  assert.notEqual(target.style.backgroundImage, "", "the CSS fallback shows while the ribbon waits");
  const late = browser.createTarget();
  const lateRibbon = createRibbon({ target: late });
  assert.equal(lateRibbon.getMetrics().renderer, "webgl2", "a ribbon created meanwhile waits too");
  browser.advance(200);
  assert.equal(copies(target), 0);

  canvas.dispatch("webglcontextlost");
  canvas.gl.lost = false;
  canvas.dispatch("webglcontextrestored");
  browser.advance(200);
  for (const [block, instance] of [[target, ribbon], [late, lateRibbon]]) {
    assert.equal(instance.getMetrics().renderer, "webgl2");
    assert.equal(block.children.length, 1, "one canvas in the block");
    assert.ok(copies(block) > 0);
    assert.equal(block.style.backgroundImage, "", "the ribbon replaces the fallback");
    assert.equal(block.style.backgroundColor, "");
  }
  assert.equal(canvas.gl.liveTextures, 2 * textures, "one renderer per ribbon");
  assert.equal(browser.webglContexts, 1, "the same context, restored");
});

test("a context lost while the shared programs build falls back to CSS if the restore cannot build them", () => {
  const browser = loseContextDuringProgramBuild();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  const [canvas] = browser.canvases;
  canvas.dispatch("webglcontextlost");
  canvas.gl.failSetup = true;
  canvas.gl.lost = false;
  canvas.dispatch("webglcontextrestored");
  assert.equal(ribbon.getMetrics().renderer, "css");
  assert.equal(ribbonCanvasOf(target), undefined);
  assert.notEqual(target.style.backgroundImage, "");
  assert.equal(browser.pendingFrames(), 0);
  assert.equal(canvas.gl.lost, true, "the dead context is freed");
});

test("a context lost again right after a restore does not send the ribbon to CSS", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  browser.advance(100);
  const [canvas] = browser.canvases;
  canvas.dispatch("webglcontextlost");
  canvas.dispatch("webglcontextrestored");
  canvas.gl.lost = true; // lost again, and its event has not fired yet
  browser.advance(100);
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
  canvas.dispatch("webglcontextlost");
  canvas.gl.lost = false;
  canvas.dispatch("webglcontextrestored");
  const before = copies(target);
  browser.advance(100);
  assert.ok(copies(target) > before);
});

test("a restore event that finds the context lost again waits for the next one", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  browser.advance(100);
  const [canvas] = browser.canvases;
  canvas.dispatch("webglcontextlost");
  canvas.gl.lost = true;
  canvas.dispatch("webglcontextrestored");
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
  canvas.dispatch("webglcontextlost");
  canvas.gl.lost = false;
  canvas.dispatch("webglcontextrestored");
  const before = copies(target);
  browser.advance(100);
  assert.ok(copies(target) > before);
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
});

test("a frame drawn on a context lost before its event copies nothing", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  createRibbon({ target });
  browser.advance(100);
  const before = copies(target);
  browser.canvases[0].gl.lost = true; // its drawing buffer now reads 0 × 0
  browser.advance(100);
  assert.equal(copies(target), before, "the last good image stays");
});

test("a ribbon that comes back on screen waits for a context lost before its event", () => {
  const browser = installFakeBrowser();
  const screen = browser.useIntersectionObserver();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target });
  browser.advance(100);
  screen.show(false);
  const [canvas] = browser.canvases;
  canvas.gl.lost = true;
  screen.show(true);
  browser.advance(100);
  assert.equal(ribbon.getMetrics().renderer, "webgl2");
  canvas.dispatch("webglcontextlost");
  canvas.gl.lost = false;
  canvas.dispatch("webglcontextrestored");
  const before = copies(target);
  browser.advance(100);
  assert.ok(copies(target) > before);
});

// A ribbon on the whole page: no target, <body> or <html>. It draws in a layer
// of its own, first in <body>, the size of the screen.

/** The first child of <body>: where a ribbon on the whole page puts its layer. */
const pageLayer = (browser) => browser.document.body.children[0];

const layerPlacement = (layer) => {
  const { position, top, right, bottom, left, width, height } = layer.style;
  return { position, top, right, bottom, left, width, height };
};

/** At the top of the page, one window high (the fake window is 800 px high). */
const SCROLLING = { position: "absolute", top: "0", right: "", bottom: "", left: "0", width: "100%", height: "800px" };
const FIXED = { position: "fixed", top: "0", right: "0", bottom: "0", left: "0", width: "auto", height: "auto" };

test("a ribbon without a target draws in a layer of its own, first in the body, one screen high", () => {
  const browser = installFakeBrowser();
  const { body } = browser.document;
  const content = browser.createTarget();
  body.appendChild(content);
  const ribbon = createRibbon();
  const layer = pageLayer(browser);
  assert.deepEqual(body.children, [layer, content]);
  assert.equal(ribbon.target, body);
  assert.ok(ribbonCanvasOf(layer), "the canvas is in the layer");
  assert.deepEqual(layerPlacement(layer), SCROLLING);
  assert.equal(layer.style.zIndex, "-1");
  assert.equal(layer.style.pointerEvents, "none");
  assert.equal(layer.attributes["aria-hidden"], "true");
  assert.equal(body.style.isolation, "isolate", "the layer stays behind the content");
  assert.equal(body.style.position, "", "the layer starts at the top of the page");
  browser.advance(200);
  assert.ok(copies(layer) > 0);
});

test("document.body and document.documentElement as target put the ribbon on the whole page too", () => {
  for (const pick of [(page) => page.body, (page) => page.documentElement]) {
    const browser = installFakeBrowser();
    const target = pick(browser.document);
    const ribbon = createRibbon({ target });
    assert.equal(ribbon.target, target);
    const layer = pageLayer(browser);
    assert.ok(ribbonCanvasOf(layer));
    assert.deepEqual(layerPlacement(layer), SCROLLING);
    assert.equal(browser.document.documentElement.children.length, 0);
    assert.equal(browser.document.documentElement.style.isolation, "");
    for (const each of created.splice(0)) each.destroy();
  }
});

test("attachment fixed keeps the layer on the screen, behind the content", () => {
  const browser = installFakeBrowser();
  createRibbon({ attachment: "fixed" });
  const layer = pageLayer(browser);
  assert.deepEqual(layerPlacement(layer), FIXED);
  assert.equal(layer.style.zIndex, "-1");
  assert.ok(ribbonCanvasOf(layer));
  assert.equal(browser.document.body.style.isolation, "isolate");
});

test("the scrolling layer follows the window's height, and draws at the new size", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon();
  const layer = pageLayer(browser);
  ribbon.pause();
  const before = copies(layer);
  browser.window.innerHeight = 700;
  browser.window.dispatch("resize");
  assert.equal(layer.style.height, "700px");
  assert.equal(copies(layer), before + 1);
});

test("the scrolling layer follows a phone's toolbar through visualViewport", () => {
  const browser = installFakeBrowser();
  const viewport = browser.useVisualViewport();
  const ribbon = createRibbon();
  const layer = pageLayer(browser);
  ribbon.pause();
  const before = copies(layer);
  browser.window.innerHeight = 740; // the toolbar comes back
  viewport.resize();
  assert.equal(layer.style.height, "740px");
  assert.equal(copies(layer), before + 1);
  viewport.resize(); // a pinch zoom: the window keeps its height
  assert.equal(layer.style.height, "740px");
  assert.equal(copies(layer), before + 1, "nothing to redraw");
});

test("the scrolling layer keeps its height during a pinch zoom", () => {
  const browser = installFakeBrowser();
  const viewport = browser.useVisualViewport();
  createRibbon();
  const layer = pageLayer(browser);
  viewport.scale = 2;
  browser.window.innerHeight = 400;
  browser.window.dispatch("resize");
  viewport.resize();
  assert.equal(layer.style.height, "800px");
  viewport.scale = 1;
  browser.window.innerHeight = 700;
  browser.window.dispatch("resize");
  assert.equal(layer.style.height, "700px");
});

test("the scrolling layer pauses once it leaves the screen", () => {
  const browser = installFakeBrowser();
  const screen = browser.useIntersectionObserver();
  createRibbon();
  const layer = pageLayer(browser);
  assert.deepEqual(screen.observed(), [layer]);
  browser.advance(100);
  screen.show(false);
  assert.equal(browser.pendingFrames(), 0);
  screen.show(true);
  assert.equal(browser.pendingFrames(), 1);
});

test("update moves the layer between scroll and fixed", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon();
  const layer = pageLayer(browser);
  const canvas = ribbonCanvasOf(layer);
  ribbon.update({ attachment: "fixed" });
  assert.equal(pageLayer(browser), layer);
  assert.equal(ribbonCanvasOf(layer), canvas);
  assert.deepEqual(layerPlacement(layer), FIXED);
  browser.window.innerHeight = 500;
  browser.window.dispatch("resize");
  assert.equal(layer.style.height, "auto", "a fixed layer takes the screen's size from CSS");
  ribbon.update({ attachment: "scroll" });
  assert.deepEqual(layerPlacement(layer), { ...SCROLLING, height: "500px" });
  ribbon.update({ attachment: "fixed" });
  // A preset holds every setting, attachment included.
  ribbon.update({ preset: "afterglow" });
  assert.equal(ribbon.getSettings().attachment, "scroll");
  assert.equal(layer.style.position, "absolute");
  assert.throws(() => ribbon.update({ attachment: "sticky" }), TypeError);
  assert.equal(layer.style.position, "absolute");
});

test("destroy removes the layer and puts the page back as it was", () => {
  const browser = installFakeBrowser();
  const viewport = browser.useVisualViewport();
  const { body } = browser.document;
  body.style.isolation = "auto";
  const content = browser.createTarget();
  body.appendChild(content);
  const listeners = browser.window.listenerCount();
  const ribbon = createRibbon({ attachment: "fixed" });
  browser.advance(100);
  ribbon.destroy();
  assert.deepEqual(body.children, [content]);
  assert.equal(body.style.isolation, "auto");
  assert.equal(body.style.position, "");
  assert.equal(browser.window.listenerCount(), listeners);
  assert.equal(viewport.listenerCount(), 0);
  assert.equal(browser.pendingFrames(), 0);
});

test("a block keeps its own size and place, whatever the attachment", () => {
  const browser = installFakeBrowser();
  const target = browser.createTarget();
  const ribbon = createRibbon({ target, attachment: "fixed" });
  assert.equal(ribbon.getSettings().attachment, "fixed");
  assert.equal(browser.document.body.children.length, 0);
  assert.equal(target.children[0], ribbonCanvasOf(target));
  assert.equal(target.style.position, "relative");
  assert.equal(browser.document.body.style.isolation, "");
});

test("an invalid attachment throws before the page is touched", () => {
  const browser = installFakeBrowser();
  assert.throws(
    () => createRibbon({ attachment: "sticky" }),
    /^TypeError: dentelle: "attachment" must be one of "scroll", "fixed" \(sticky\)$/,
  );
  assert.equal(browser.document.body.children.length, 0);
  assert.equal(browser.document.body.style.isolation, "");
  assert.equal(browser.webglContexts, 0);
});

test("without WebGL2, the page's layer shows the CSS fallback", () => {
  const browser = installFakeBrowser();
  browser.setWebGL2Available(false);
  const { body } = browser.document;
  const ribbon = createRibbon();
  const layer = pageLayer(browser);
  assert.equal(ribbon.getMetrics().renderer, "css");
  assert.equal(ribbonCanvasOf(layer), undefined);
  assert.notEqual(layer.style.backgroundImage, "");
  assert.equal(body.style.backgroundImage, "");
  assert.deepEqual(layerPlacement(layer), SCROLLING);
  ribbon.update({ attachment: "fixed" });
  assert.deepEqual(layerPlacement(layer), FIXED);
  ribbon.destroy();
  assert.equal(body.children.length, 0);
  assert.equal(body.style.isolation, "");
});

test("a page's layer stays in place when a failed restore sends the ribbon to CSS", () => {
  const browser = installFakeBrowser();
  const ribbon = createRibbon();
  const layer = pageLayer(browser);
  const gl = browser.canvases[0].gl;
  browser.canvases[0].dispatch("webglcontextlost");
  gl.failSetup = true;
  browser.canvases[0].dispatch("webglcontextrestored");
  assert.equal(ribbon.getMetrics().renderer, "css");
  assert.equal(pageLayer(browser), layer);
  assert.equal(ribbonCanvasOf(layer), undefined);
  assert.notEqual(layer.style.backgroundImage, "");
  assert.deepEqual(layerPlacement(layer), SCROLLING);
  assert.equal(browser.document.body.style.isolation, "isolate");
});
