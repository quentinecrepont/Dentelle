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

test("the focus range follows the end fade, down to a quarter of each half", () => {
  const short = { ...blueHour, turn: 80, ribbonLength: 0.3 };
  const span = (endFade) => {
    const [near, far] = nearFar({ ...short, endFade });
    return far - near;
  };
  assert.ok(span(0) > span(0.24) && span(0.24) > span(1));
  // A full fade keeps a quarter of each half, like 0.75.
  assert.deepEqual(nearFar({ ...short, endFade: 1 }), nearFar({ ...short, endFade: 0.75 }));
});

test("a tilted curve moves the ends one way, away or toward the camera", () => {
  // Facing the camera at distance 1, the ends sit at the block's edges, where
  // the bend is 0.22 × curvature: tilted, it moves them by that × sin(tilt),
  // away when curvature and tilt share a sign, toward the camera when not.
  for (const tilt of [85, -85]) {
    const flat = { ...blueHour, tilt };
    const [near0, far0] = nearFar(flat);
    const zone0 = focusZone({ ...flat, focusRange: 1 }, 16 / 9);
    const gain = 0.22 * Math.abs(Math.sin((tilt * Math.PI) / 180));
    for (const curvature of [1, -1]) {
      const [near, far] = nearFar({ ...flat, curvature });
      if (curvature * tilt > 0) {
        assert.equal(near, near0, "nothing comes nearer");
        assert.ok(Math.abs(far - far0 - gain) < 1e-9);
      } else {
        assert.ok(Math.abs(near0 - near - gain) < 1e-9);
        assert.equal(far, far0, "nothing goes farther");
      }
      // Focus 0 moves half the bend: the zone grows by as much to reach the far side.
      const zone = focusZone({ ...flat, curvature, focusRange: 1 }, 16 / 9);
      assert.ok(Math.abs(zone - zone0 - gain / 2) < 1e-9);
    }
  }
  // Untilted, the bend stays across the view: the focus does not move.
  assert.deepEqual(nearFar({ ...blueHour, curvature: 1 }), nearFar(blueHour));
});

test("focus -1 and 1 stay on the threads of a tilted curve", () => {
  const curved = { ...blueHour, tilt: 85, curvature: 1 };
  // The bend goes away from the camera: focus -1 stays on the nearest threads.
  const [near] = nearFar(curved);
  assert.ok(Math.abs(near - 2.64) < 0.02, `focus -1 at ${near}`);
  // Farther back the ribbon spans more of the bend: focus 1 follows its ends.
  const [, far] = nearFar({ ...curved, distance: 2.5 });
  assert.ok(far > 8, `focus 1 at ${far}`);
});

test("the focus stays finite and ordered at the extremes of end fade and curvature", () => {
  const short = { ...blueHour, turn: 80, ribbonLength: 0.3 };
  const settings = [
    { ...short, endFade: 1 },
    { ...short, endFade: 0 },
  ];
  for (const base of [blueHour, short, { ...blueHour, turn: -80 }]) {
    for (const curvature of [1, -1]) {
      for (const tilt of [85, -85]) settings.push({ ...base, curvature, tilt });
    }
  }
  for (const s of settings) {
    const [near, far] = nearFar(s);
    assert.ok(Number.isFinite(near) && Number.isFinite(far));
    assert.ok(near >= 0.1 && near < far);
    for (const focus of [-0.5, 0, 0.5]) {
      const depth = focusDepth({ ...s, focus }, 16 / 9);
      assert.ok(near < depth && depth < far);
      for (const focusRange of [0, 0.5, 1]) {
        const zone = focusZone({ ...s, focus, focusRange }, 16 / 9);
        assert.ok(Number.isFinite(zone) && zone >= 0);
      }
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
    { ...blueHour, turn: 80, ribbonLength: 0.3, endFade: 1 },
    { ...blueHour, turn: -80, ribbonLength: 3, tilt: 85, roll: 45 },
    { ...blueHour, turn: 50, tilt: -85, curvature: 1 },
    { ...blueHour, turn: -80, tilt: 85, curvature: -1 },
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
