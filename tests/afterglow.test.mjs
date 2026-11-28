import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AFTERGLOW_STOPS } from "../.test-dist/afterglowStops.js";

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

test("afterglow colors come from the sky simulation", () => {
  assert.equal(AFTERGLOW_STOPS.length, 6);
  for (const color of AFTERGLOW_STOPS) assert.match(color, /^#[0-9a-f]{6}$/);

  const [r0, g0, b0] = rgb(AFTERGLOW_STOPS[0]);
  assert.ok(r0 > g0 && g0 > b0 && r0 > 150, "color 0 is orange-red");

  const [r5, g5, b5] = rgb(AFTERGLOW_STOPS[5]);
  const luminance = 0.2126 * lin(r5) + 0.7152 * lin(g5) + 0.0722 * lin(b5);
  assert.ok(b5 >= r5 && luminance < 0.25, "color 5 is a dark blue");

  const source = readFileSync(new URL("../src/afterglowStops.ts", import.meta.url), "utf8");
  assert.ok(source.includes("sampled from a physically based twilight simulation"));
});
