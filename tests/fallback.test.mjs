import assert from "node:assert/strict";
import { test } from "node:test";
import { cssFallback } from "../.test-dist/fallback.js";
import { ribbonPresets } from "../.test-dist/presets.js";

const blueHour = ribbonPresets["blue-hour"];

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / 0.85)`;
}

test("fallback uses the ribbon colors", () => {
  const { backgroundColor, backgroundImage } = cssFallback(blueHour);
  assert.equal(backgroundColor, blueHour.background);
  for (const color of blueHour.colorStops) {
    assert.ok(backgroundImage.includes(rgb(color)), `${color} missing in ${backgroundImage}`);
  }
});

test("fallback band follows the height", () => {
  const { backgroundImage } = cssFallback({ ...blueHour, height: 0.3 });
  const first = /rgb\([^)]*\/ 0\.85\) ([\d.]+)%/.exec(backgroundImage);
  assert.ok(first, backgroundImage);
  const position = Number(first[1]);
  assert.ok(position >= 0 && position <= 30, `first opaque stop at ${position}%`);
});
