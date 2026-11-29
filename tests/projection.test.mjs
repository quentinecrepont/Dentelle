import assert from "node:assert/strict";
import test from "node:test";
import { FOCAL, focalLength, focusDepth, focusZone } from "../.test-dist/projection.js";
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

test("the default length keeps the focus of 0.1 exactly", () => {
  // Values given by 0.1.2, before the length was an option.
  const nacreous = ribbonPresets["nacreous-cloud"];
  assert.equal(focusDepth({ ...blueHour, turn: 50, focus: 0.5 }, 16 / 9), 4.82219648794984);
  assert.equal(focusDepth({ ...blueHour, turn: 50, focus: 0.5 }, 3), 7.417609368330677);
  assert.equal(focusDepth({ ...nacreous, turn: -30, roll: 20, focus: -1 }, 16 / 9), 1.77835843646708);
  assert.equal(focusDepth({ ...blueHour, turn: 80, focus: 1 }, 16 / 9), 6.829231492209482);
});

/** Depths of focus -1 and 1: the nearest and the farthest visible parts of the ribbon. */
const nearFar = (s) => [-1, 1].map((focus) => focusDepth({ ...s, focus }, 16 / 9));

test("a shorter ribbon narrows the focus range, which stays finite and ordered", () => {
  for (const turn of [50, 80, -80]) {
    const [near3, far3] = nearFar({ ...blueHour, turn, ribbonLength: 3 });
    for (const ribbonLength of [0.6, 0.3]) {
      const [near, far] = nearFar({ ...blueHour, turn, ribbonLength });
      assert.ok(Number.isFinite(near) && Number.isFinite(far));
      assert.ok(near >= 0.1 && near < far);
      assert.ok(far - near < far3 - near3);
    }
  }
});

test("the sharp zone is empty at 0", () => {
  for (const turn of [0, 80]) assert.equal(focusZone({ ...blueHour, turn, focusRange: 0 }, 16 / 9), 0);
});

test("at 1 the sharp zone reaches the whole ribbon, from any focus", () => {
  const settings = [
    blueHour,
    { ...ribbonPresets["nacreous-cloud"], turn: 50 },
    { ...blueHour, turn: 80, ribbonLength: 0.3, endFade: 0 },
    { ...blueHour, turn: -80, ribbonLength: 3, tilt: 85, roll: 45 },
  ];
  for (const s of settings) {
    const [near, far] = nearFar(s);
    for (const focus of [-1, 0, 1]) {
      const depth = focusDepth({ ...s, focus }, 16 / 9);
      const zone = focusZone({ ...s, focus, focusRange: 1 }, 16 / 9);
      assert.ok(Number.isFinite(zone) && zone > 0);
      assert.ok(depth - zone <= near && depth + zone >= far);
      assert.equal(focusZone({ ...s, focus, focusRange: 0.5 }, 16 / 9), zone / 2);
    }
  }
});

test("at 1 the sharp zone takes in the outermost threads too", () => {
  // Facing the camera, Blue Hour's extreme thickness in depth:
  // 0.7 × amplitude + width + 0.25 × turbulence.
  const zone = focusZone({ ...blueHour, focusRange: 1 }, 16 / 9);
  assert.ok(Math.abs(zone - (0.7 * 0.2 + 0.2 + 0.25 * 0.08)) < 1e-9);
});
