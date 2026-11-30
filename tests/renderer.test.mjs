import assert from "node:assert/strict";
import { test } from "node:test";
import { __internals } from "../dist/index.js";
import { installFakeBrowser } from "./fake-browser.mjs";

const { createPrograms, RibbonRenderer, QUALITY_LEVELS, ribbonPresets, renderSize } = __internals;
const blueHour = ribbonPresets["blue-hour"];

/** Renders one frame of an 800 × 450 block on a fake WebGL2 context. */
function renderOnce(settings, devicePixelRatio = 1, hdr = true) {
  installFakeBrowser();
  const gl = document.createElement("canvas").getContext("webgl2");
  const renderer = new RibbonRenderer(gl, createPrograms(gl), hdr);
  const quality = QUALITY_LEVELS[0];
  renderer.render({
    settings,
    time: 1.5,
    size: renderSize(800, 450, devicePixelRatio, quality.resolution, 16384),
    quality,
  });
  return { gl };
}

test("blue hour draws threads, depth of field, halo, composition and output", () => {
  const { gl } = renderOnce(blueHour);
  assert.equal(gl.instancedDraws, 1);
  assert.equal(gl.draws, 5);
});

test("afterglow skips the depth of field pass", () => {
  const { gl } = renderOnce(ribbonPresets.afterglow);
  assert.equal(gl.instancedDraws, 1);
  assert.equal(gl.draws, 4);
});

test("a gaussian blur adds two passes, a bokeh one", () => {
  assert.equal(renderOnce({ ...blueHour, blur: "gaussian" }).gl.draws, 7);
  assert.equal(renderOnce({ ...blueHour, blur: "bokeh" }).gl.draws, 6);
});

test("draws one instance per thread", () => {
  const { gl } = renderOnce(blueHour);
  assert.equal(gl.lastInstanced.instanceCount, blueHour.threads);
  assert.equal(gl.lastInstanced.count, 2 * (720 + 1));
});

test("the grain draws with an integer hash, not a sine hash", () => {
  // A sine-based draw makes patterns on some graphics cards. SwiftShader
  // computes sin at full precision, so no pixel check can catch it: the
  // output shader's source is checked instead.
  installFakeBrowser();
  const gl = document.createElement("canvas").getContext("webgl2");
  const sources = [];
  gl.shaderSource = (shader, source) => sources.push(source);
  createPrograms(gl);
  const output = sources.filter((source) => source.includes("uGrain"));
  assert.equal(output.length, 1);
  assert.match(output[0], /pcg3d/);
  assert.doesNotMatch(output[0], /fract\(sin\(/);
});

test("passes the length, the end fade and the sharp zone to the threads", () => {
  const today = renderOnce(blueHour).gl.uniforms;
  assert.equal(today.uLength, 3);
  assert.equal(today.uEndFade, 0.24);
  assert.equal(today.uFocusZone, 0);
  const shorter = renderOnce({ ...blueHour, ribbonLength: 0.6, endFade: 0, focusRange: 1 }).gl.uniforms;
  assert.equal(shorter.uLength, 0.6);
  assert.equal(shorter.uEndFade, 0);
  assert.ok(Number.isFinite(shorter.uFocusZone) && shorter.uFocusZone > 0);
});

test("the thread shader reads the length, the end fade and the sharp zone", () => {
  // A uniform the shader does not declare would be set on nothing, silently.
  installFakeBrowser();
  const gl = document.createElement("canvas").getContext("webgl2");
  const sources = [];
  gl.shaderSource = (shader, source) => sources.push(source);
  createPrograms(gl);
  const threads = sources.filter((source) => source.includes("ribbonPoint"));
  assert.equal(threads.length, 1);
  for (const name of ["uLength", "uEndFade", "uFocusZone"]) {
    assert.match(threads[0], new RegExp(`uniform float [^;]*\\b${name}\\b`));
  }
});

test("passes the color mix to the threads", () => {
  assert.equal(renderOnce(blueHour).gl.uniforms.uColorMix, 0);
  assert.equal(renderOnce({ ...blueHour, colorMix: 0.5 }).gl.uniforms.uColorMix, 0.5);
});

test("each thread's random place in the palette comes from an integer hash of its index", () => {
  // Like the grain, it is checked on the source: a sine hash makes patterns
  // on some graphics cards, and SwiftShader would not show them.
  installFakeBrowser();
  const gl = document.createElement("canvas").getContext("webgl2");
  const sources = [];
  gl.shaderSource = (shader, source) => sources.push(source);
  createPrograms(gl);
  const vertex = sources.find((source) => source.includes("ribbonPoint"));
  const fragment = sources.find((source) => source.includes("stopColor"));
  assert.match(fragment, /uniform float [^;]*\buColorMix\b/);
  // One value per thread, the same at every vertex: flat, from the thread index only.
  assert.match(vertex, /\bflat out float vThreadRandom;/);
  assert.match(fragment, /\bflat in float vThreadRandom;/);
  const hash = vertex.slice(vertex.indexOf("float threadRandom("), vertex.indexOf("\n}\n", vertex.indexOf("float threadRandom(")));
  assert.match(hash, /\buint\b/);
  assert.doesNotMatch(hash, /\bsin\(|uTime|gl_VertexID/);
  const main = vertex.slice(vertex.indexOf("void main()"));
  assert.match(main, /vThreadRandom = threadRandom\(thread\);/);
  // Set before the early return, so that no vertex of the thread leaves it unset.
  assert.ok(main.indexOf("vThreadRandom =") < main.indexOf("return;"));
  // The color moves from the place across the ribbon toward the thread's own.
  assert.match(fragment, /stopColor\(mix\(s, vThreadRandom, uColorMix\)\)/);
});

test("draws the output at the device-pixel size", () => {
  assert.deepEqual(renderOnce(blueHour, 2).gl.viewports.at(-1), [0, 0, 1600, 900]);
});

test("without float render targets, the targets are sRGB 8 bit, which keeps darks smooth", () => {
  const { gl } = renderOnce(blueHour, 1, false);
  assert.ok(gl.formats.length > 0);
  for (const f of gl.formats) {
    assert.deepEqual(f, { internalFormat: gl.SRGB8_ALPHA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE });
  }
});

test("with float render targets, the targets stay RGBA16F", () => {
  const { gl } = renderOnce(blueHour, 1, true);
  assert.ok(gl.formats.length > 0);
  for (const f of gl.formats) {
    assert.deepEqual(f, { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT });
  }
});
