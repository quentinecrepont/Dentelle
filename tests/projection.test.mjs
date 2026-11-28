import assert from "node:assert/strict";
import test from "node:test";
import { FOCAL, focalLength, focusDepth } from "../.test-dist/projection.js";
import { ribbonPresets } from "../.test-dist/presets.js";

const blueHour = ribbonPresets["blue-hour"];

test("keeps the 40° field on a 16:9 block", () => {
  assert.equal(focalLength(16 / 9), FOCAL);
});

test("caps the horizontal field at 75° on wide blocks", () => {
  assert.ok(Math.abs(focalLength(3) - 3 / 0.76732699) < 1e-6);
});

test("focus spans the visible ribbon", () => {
  const depth = (focus) => focusDepth({ ...blueHour, turn: 50, focus }, 16 / 9);
  const [a, b, c] = [-1, 0, 1].map(depth);
  assert.ok(a < b && b < c);
  assert.ok(a >= 0.1);
});

test("focus 0 sits at the ribbon centre when facing the camera", () => {
  const s = { ...blueHour, turn: 0, focus: 0 };
  assert.ok(Math.abs(focusDepth(s, 16 / 9) - s.distance * focalLength(16 / 9)) < 1e-6);
});
