import assert from "node:assert/strict";
import test from "node:test";
import { QUALITY_LEVELS, fixedLevel } from "../.test-dist/quality.js";

test("fixed modes map to levels", () => {
  assert.equal(fixedLevel("high"), 0);
  assert.equal(fixedLevel("medium"), 2);
  assert.equal(fixedLevel("low"), 3);
  assert.equal(fixedLevel("auto"), null);
});

test("levels lower cost step by step", () => {
  for (const key of ["resolution", "lensSamples", "segments"]) {
    for (let i = 1; i < QUALITY_LEVELS.length; i++) {
      assert.ok(QUALITY_LEVELS[i][key] < QUALITY_LEVELS[i - 1][key], `${key} at level ${i}`);
    }
  }
});

test("only the lowest level caps the output pixel ratio, at 2x", () => {
  assert.equal(QUALITY_LEVELS[3].maxOutputRatio, 2);
  for (const level of [0, 1, 2]) assert.equal(QUALITY_LEVELS[level].maxOutputRatio, undefined, `level ${level}`);
});
