import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_ADAPTIVE_QUALITY, evaluateQualitySample } from "../.test-dist/adaptiveQuality.js";

const MAX_LEVEL = 3;

/** One second of frames, all `interval` ms apart. */
const second = (interval) => Array(Math.round(1000 / interval)).fill(interval);
/** Smooth: 60 frames per second. */
const SMOOTH = second(1000 / 60);
/** Poor: 30 frames per second, a 95th percentile of 33 ms (the threshold is 28). */
const POOR = second(1000 / 30);
/** Very poor: 15 frames per second, a 95th percentile of 67 ms, over twice the threshold. */
const VERY_POOR = second(1000 / 15);
/** Neither poor nor stable: 45 frames per second, every frame 22 ms. */
const BORDERLINE = second(1000 / 45);

const at = (level) => ({ ...INITIAL_ADAPTIVE_QUALITY, level });
const run = (state, samples) =>
  samples.reduce((current, sample) => evaluateQualitySample(current, sample, MAX_LEVEL), state);

for (const [name, slowSecond] of [
  ["late", () => POOR],
  ["very late", () => VERY_POOR],
  ["late one second in two", (i) => (i % 2 === 0 ? POOR : BORDERLINE)],
]) {
  test(`a level that fails after a step up waits twice as long each time, up to 60 samples (${name})`, () => {
    // Level 0 is too slow for this device; every other level keeps up.
    let state = INITIAL_ADAPTIVE_QUALITY;
    const levels = [];
    for (let i = 0; i < 300; i++) {
      state = evaluateQualitySample(state, state.level === 0 ? slowSecond(i) : SMOOTH, MAX_LEVEL);
      levels.push(state.level);
    }
    // Each stay at level 1 lasts until the step back up to level 0.
    const waits = (levels.join("").match(/1+(?=0)/g) ?? []).map((stay) => stay.length);
    assert.deepEqual(waits.slice(0, 6), [5, 10, 20, 40, 60, 60]);
  });
}

test("a very poor sample steps down at once: one level from levels 1 and 2, two from level 0", () => {
  for (const [from, to] of [[0, 2], [1, 2], [2, 3]]) {
    const probing = evaluateQualitySample(at(from), VERY_POOR, MAX_LEVEL);
    // The lowest level is tried first, to check that stepping down helps.
    assert.equal(probing.level, MAX_LEVEL, `probe from level ${from}`);
    assert.equal(evaluateQualitySample(probing, SMOOTH, MAX_LEVEL).level, to, `from level ${from}`);
  }
  // One poor sample alone waits for a second one.
  assert.equal(evaluateQualitySample(at(0), POOR, MAX_LEVEL).level, 0);
});

test("a few long frames in a smooth second are not a very poor sample", () => {
  // Three 100 ms long tasks (a page load, a route change): the p95 is over
  // twice the poor threshold, but most frames keep up.
  const longTasks = [...Array(57).fill(1000 / 60), 100, 100, 100];
  const after = evaluateQualitySample(at(0), longTasks, MAX_LEVEL);
  assert.equal(after.level, 0);
  assert.equal(after.probe, null);
});

test("a very poor sample is measured against the screen's baseline", () => {
  // A 30 Hz cadence already accepted (battery saving): 15 frames per second is
  // poor there, not very poor, so it waits for a second poor sample.
  const throttled = { ...at(0), baselineIntervalMs: 1000 / 30 };
  assert.equal(evaluateQualitySample(throttled, VERY_POOR, MAX_LEVEL).level, 0);
});

test("a borderline sample keeps the count of poor samples, a stable one resets it", () => {
  const probing = run(at(1), [POOR, BORDERLINE, POOR]);
  assert.equal(probing.level, MAX_LEVEL, "the probe starts");
  assert.equal(evaluateQualitySample(probing, SMOOTH, MAX_LEVEL).level, 2);
  assert.equal(run(at(1), [POOR, SMOOTH, POOR]).level, 1);
});
