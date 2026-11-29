import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The thread shader evaluates the noise a dozen times per vertex. Under that
// load, some GPU compilers (Direct3D on Windows) compute floor(p) and fract(p)
// from two copies of p that differ by one rounding step. On a lattice line,
// the point then lands one cell too far and the thread's direction breaks into
// a sliver. The offset in the cell is p - floor(p) instead: if the copies
// differ, it comes out a hair below zero, which is still the right place.
test("the noise takes its offset in the cell from floor(), never from fract()", async () => {
  const source = await readFile(new URL("../src/shaders/noise.ts", import.meta.url), "utf8");
  assert.equal(source.match(/f = fract\(p\)/g), null);
  assert.equal(source.match(/vec2 i = floor\(p\), f = p - i;/g)?.length, 3);
});
