import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_ADAPTIVE_QUALITY, evaluateQualitySample } from "../.test-dist/adaptiveQuality.js";

const MAX_LEVEL = 3;

/** One second of frames, all `interval` ms apart. */
const second = (interval) => Array(Math.round(1000 / interval)).fill(interval);
/** One second of frames, their intervals repeating `pattern`. */
const secondOf = (pattern) => {
  const frames = [];
  for (let total = 0; total < 1000; total += frames.at(-1)) {
    frames.push(pattern[frames.length % pattern.length]);
  }
  return frames;
};
/** Smooth: 60 frames per second. */
const SMOOTH = second(1000 / 60);
/**
 * Poor: 40 frames per second, every frame slow (over 21 ms), but faster than
 * about 37 frames per second, so not very poor.
 */
const POOR = second(1000 / 40);
/** Very poor: 15 frames per second, every frame slow. */
const VERY_POOR = second(1000 / 15);
/**
 * Neither poor nor stable: 60 Hz with 6 frames of 25 ms in the second, a
 * tenth of the frames slow and a 95th percentile of 25 ms.
 */
const BORDERLINE = [...Array(52).fill(1000 / 60), ...Array(6).fill(25)];

const at = (level) => ({ ...INITIAL_ADAPTIVE_QUALITY, level });
const run = (state, samples) =>
  samples.reduce((current, sample) => evaluateQualitySample(current, sample, MAX_LEVEL), state);

for (const [name, slowSecond] of [
  ["late", () => POOR],
  ["very late", () => VERY_POOR],
  ["late one second in two", (i) => (i % 2 === 0 ? POOR : BORDERLINE)],
  ["28 frames per second", () => second(35)],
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
  // Three 100 ms long tasks (a page load, a route change): the 95th
  // percentile is high, but most frames keep up.
  const longTasks = [...Array(57).fill(1000 / 60), 100, 100, 100];
  const after = evaluateQualitySample(at(0), longTasks, MAX_LEVEL);
  assert.equal(after.level, 0);
  assert.equal(after.probe, null);
});

test("a very poor sample is measured against the screen's baseline", () => {
  // 20 frames per second is very poor against a 60 Hz screen.
  const twenty = second(1000 / 20);
  assert.equal(evaluateQualitySample(at(0), twenty, MAX_LEVEL).level, MAX_LEVEL);
  // A 30 Hz cadence already accepted (battery saving): there it is poor, not
  // very poor, so it waits for a second poor sample.
  const throttled = { ...at(0), baselineIntervalMs: 1000 / 30 };
  const after = evaluateQualitySample(throttled, twenty, MAX_LEVEL);
  assert.equal(after.level, 0);
  assert.equal(after.poorSamples, 1);
});

test("a borderline sample keeps the count of poor samples, a stable one resets it", () => {
  const probing = run(at(1), [POOR, BORDERLINE, POOR]);
  assert.equal(probing.level, MAX_LEVEL, "the probe starts");
  assert.equal(evaluateQualitySample(probing, SMOOTH, MAX_LEVEL).level, 2);
  assert.equal(run(at(1), [POOR, SMOOTH, POOR]).level, 1);
});

// Measured on an iPhone 17 Pro Max in Safari, Blue Hour in a 440 × 1600
// block: level 2 held 60 frames per second; level 1 about 43, the ProMotion
// screen switching between 60 Hz (16.7 ms) and 40 Hz (25 ms) frames; level 0
// about 28, frames 35 ms apart. Safari's timestamps put most 40 Hz frames at
// 22 to 24 ms (a median interval of 22 ms), and level 1 stayed 13 seconds.
for (const [name, sample] of [
  ["as the screen paces them", secondOf([1000 / 60, 25])],
  ["as Safari reported them", secondOf([17, 24, 23, 24, 22, 24, 23])],
]) {
  test(`level 1 on a screen switching between 60 and 40 Hz steps down within two seconds (${name})`, () => {
    let state = at(1);
    for (let i = 0; i < 2 && !state.probe; i++) {
      state = evaluateQualitySample(state, sample, MAX_LEVEL);
    }
    assert.equal(state.level, MAX_LEVEL, "the probe starts");
    assert.deepEqual(state.probe && [state.probe.fromLevel, state.probe.toLevel], [1, 2]);
    // Level 2 holds 60 frames per second: the step down helps and stays.
    assert.equal(evaluateQualitySample(state, SMOOTH, MAX_LEVEL).level, 2);
  });
}

test("level 0 at 28 frames per second steps down two levels after one second", () => {
  const probing = evaluateQualitySample(at(0), second(35), MAX_LEVEL);
  assert.equal(probing.level, MAX_LEVEL, "the probe starts at once");
  assert.equal(probing.probe?.toLevel, 2);
  assert.equal(evaluateQualitySample(probing, SMOOTH, MAX_LEVEL).level, 2);
});

for (const [name, sample] of [
  ["60 Hz", SMOOTH],
  ["60 Hz in Safari's whole milliseconds", secondOf([17, 16, 17])],
]) {
  test(`level 2 at 60 frames per second is stable, never poor (${name})`, () => {
    let state = at(2);
    // The fifth stable sample steps up to level 1.
    for (let i = 1; i < 5; i++) {
      state = evaluateQualitySample(state, sample, MAX_LEVEL);
      assert.equal(state.level, 2);
      assert.equal(state.poorSamples, 0);
      assert.equal(state.stableSamples, i);
      assert.equal(state.probe, null);
    }
  });
}

// Measured after the fix: level 2 held 60 frames per second, and each step up
// to level 1 cost 3 to 4 seconds at about 46 (two poor samples, the probe at
// level 3, then level 2). Level 2 was measured already: go straight back.
for (const [name, sample] of [
  ["as the screen paces them", secondOf([1000 / 60, 25])],
  ["as Safari reported them", secondOf([17, 24, 23, 24, 22, 24, 23])],
]) {
  test(`a level that runs late right after a step up returns after one sample, without a probe (${name})`, () => {
    let state = run(at(2), Array(5).fill(SMOOTH));
    assert.deepEqual([state.level, state.steppedUpTo], [1, 1], "precondition: stepped up to level 1");
    state = evaluateQualitySample(state, sample, MAX_LEVEL);
    assert.equal(state.level, 2);
    assert.equal(state.probe, null);
    assert.equal(state.steppedUpTo, null);
    assert.equal(state.stableSamplesNeeded[1], 10);
    // The next step up to level 1 waits for twice as many stable samples.
    state = run(state, Array(9).fill(SMOOTH));
    assert.equal(state.level, 2);
    state = evaluateQualitySample(state, SMOOTH, MAX_LEVEL);
    assert.equal(state.level, 1);
  });
}

test("a step up holds after 5 stable samples: a later poor one takes the usual path", () => {
  // Three 100 ms long tasks from the page in a smooth second: poor by the 95th percentile.
  const longTasks = [...Array(57).fill(1000 / 60), 100, 100, 100];
  // Level 0 needs 20 stable samples, so level 1 stays while it is measured.
  const start = { ...at(2), stableSamplesNeeded: { 0: 20 } };
  const steppedUp = run(start, Array(5).fill(SMOOTH));
  assert.deepEqual([steppedUp.level, steppedUp.steppedUpTo], [1, 1], "precondition: stepped up to level 1");

  const held = run(steppedUp, Array(5).fill(SMOOTH));
  assert.equal(held.steppedUpTo, null, "the step up held");
  const after = evaluateQualitySample(held, longTasks, MAX_LEVEL);
  assert.deepEqual([after.level, after.poorSamples, after.probe], [1, 1, null]);
  assert.deepEqual(after.stableSamplesNeeded, { 0: 20 });

  // One stable sample short, the step up has not held yet: back to level 2.
  const early = evaluateQualitySample(run(steppedUp, Array(4).fill(SMOOTH)), longTasks, MAX_LEVEL);
  assert.deepEqual([early.level, early.probe, early.stableSamplesNeeded[1]], [2, null, 10]);
});

test("a level reached by stepping down still waits for two poor samples and the probe", () => {
  // Level 2 reached from level 0 through a probe.
  let state = run(at(0), [second(35), SMOOTH]);
  assert.deepEqual([state.level, state.steppedUpTo], [2, null], "precondition: stepped down to level 2");
  state = evaluateQualitySample(state, POOR, MAX_LEVEL);
  assert.deepEqual([state.level, state.poorSamples, state.probe], [2, 1, null]);
  state = evaluateQualitySample(state, POOR, MAX_LEVEL);
  assert.equal(state.level, MAX_LEVEL, "the probe starts");
  assert.deepEqual([state.probe.fromLevel, state.probe.toLevel], [2, 3]);
  // A level that was never stepped up to, the same.
  const after = evaluateQualitySample(at(1), POOR, MAX_LEVEL);
  assert.deepEqual([after.level, after.poorSamples, after.probe], [1, 1, null]);
  assert.deepEqual(after.stableSamplesNeeded, {});
});

test("frames locked to 60, 90 or 120 Hz are never slow", () => {
  // Each drawn frame is sampled with the screen interval that ended on it.
  // At 120 Hz that is 8.3 ms; between drawn frames, every other one, 16.7 ms.
  for (const [name, sample] of [
    ["120 Hz", second(1000 / 120)],
    ["120 Hz, between drawn frames", second(1000 / 60)],
    ["90 Hz", second(1000 / 90)],
    ["60 Hz", second(1000 / 60)],
    ["120 Hz in whole milliseconds", secondOf([8, 9, 8])],
    ["90 Hz in whole milliseconds", secondOf([11, 11, 12])],
  ]) {
    const after = evaluateQualitySample(at(1), sample, MAX_LEVEL);
    assert.equal(after.poorSamples, 0, name);
    assert.equal(after.stableSamples, 1, name);
  }
});
