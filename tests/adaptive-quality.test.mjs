import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_ADAPTIVE_QUALITY, evaluateQualitySample } from "../.test-dist/adaptiveQuality.js";

const MAX_LEVEL = 3;

/** One second of frames on a device where level 0 is too slow and every other level keeps up. */
const secondAt = (level) => (level === 0 ? Array(30).fill(1000 / 30) : Array(60).fill(1000 / 60));

test("a level that fails after a step up waits twice as long each time, up to 60 samples", () => {
  let state = INITIAL_ADAPTIVE_QUALITY;
  const levels = [];
  for (let i = 0; i < 300; i++) {
    state = evaluateQualitySample(state, secondAt(state.level), MAX_LEVEL);
    levels.push(state.level);
  }
  // Each stay at level 1 lasts until the step back up to level 0.
  const waits = levels.join("").match(/1+(?=0)/g).map((run) => run.length);
  assert.deepEqual(waits.slice(0, 6), [5, 10, 20, 40, 60, 60]);
});
