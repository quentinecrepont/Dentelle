import assert from "node:assert/strict";
import test from "node:test";
import { QUALITY_LEVELS } from "../.test-dist/quality.js";
import { renderSize } from "../.test-dist/renderSize.js";

const GPU_LIMIT = 16384;
const RESOLUTIONS = QUALITY_LEVELS.map((level) => level.resolution);

/** The sizes of dentelle 0.1.0 before the cap, as renderer.ts computed them. */
function uncapped(width, height, devicePixelRatio, resolution) {
  const screen = Math.min(3, devicePixelRatio || 1);
  const internal = Math.min(resolution, screen);
  return {
    output: { width: Math.round(width * screen), height: Math.round(height * screen), scale: screen },
    internal: {
      width: Math.max(1, Math.round(width * internal)),
      height: Math.max(1, Math.round(height * internal)),
      scale: internal,
    },
  };
}

test("typical blocks keep their exact sizes, up to a 4K hero", () => {
  for (const [width, height, ratio] of [
    [800, 450, 1], [1280, 720, 1], [1200, 400, 1.25], [390, 844, 3], [1440, 900, 2],
    [1920, 1080, 2], [2560, 1440, 1.5], [3840, 2160, 1], [1280, 720, 3], [801, 451, 1.75],
  ]) {
    for (const resolution of RESOLUTIONS) {
      assert.deepEqual(
        renderSize(width, height, ratio, resolution, GPU_LIMIT),
        uncapped(width, height, ratio, resolution),
        `${width}×${height} at ${ratio}x, resolution ${resolution}`,
      );
    }
  }
});

test("each side stays within the GPU limit, and the block keeps its shape", () => {
  const { output, internal } = renderSize(800, 9000, 1, 1.5, 2048);
  assert.deepEqual([output.width, output.height], [182, 2048]);
  assert.deepEqual([internal.width, internal.height], [182, 2048]);
  assert.equal(output.scale, 2048 / 9000);
  assert.equal(internal.scale, 2048 / 9000);
});

test("a long page stays within the pixel budgets", () => {
  const { output, internal } = renderSize(1440, 8000, 2, 1.5, GPU_LIMIT);
  assert.ok(output.width * output.height <= 2 * 3840 * 2160, `output ${output.width}×${output.height}`);
  assert.ok(internal.width * internal.height <= 3840 * 2160, `internal ${internal.width}×${internal.height}`);
  // Still sharper than one device pixel per CSS pixel, and the internal render never finer than the output.
  assert.ok(output.scale > 1 && internal.scale <= output.scale);
  assert.equal(output.width, Math.floor(1440 * output.scale));
  assert.equal(internal.height, Math.floor(8000 * internal.scale));
});

test("a capped output draws a 3x screen at 2x", () => {
  const capped = renderSize(440, 1600, 3, 0.85, GPU_LIMIT, 2);
  assert.deepEqual(capped.output, { width: 880, height: 3200, scale: 2 });
  assert.deepEqual(capped.internal, { width: 374, height: 1360, scale: 0.85 });
  assert.equal(renderSize(440, 1600, 3, 0.85, GPU_LIMIT).output.scale, 3);
  // A screen at or under the cap keeps its own ratio.
  assert.equal(renderSize(440, 1600, 1.5, 0.85, GPU_LIMIT, 2).output.scale, 1.5);
});

test("the internal render never goes above a capped output", () => {
  for (const resolution of RESOLUTIONS) {
    for (const cap of [1, 1.25, 2]) {
      const { output, internal } = renderSize(440, 1600, 3, resolution, GPU_LIMIT, cap);
      assert.equal(output.scale, cap, `cap ${cap}`);
      assert.equal(internal.scale, Math.min(resolution, cap), `resolution ${resolution}, cap ${cap}`);
    }
  }
});

test("a block without area has nothing to render", () => {
  assert.equal(renderSize(800, 0, 1, 1.5, GPU_LIMIT), null);
  assert.equal(renderSize(0.2, 450, 1, 1.5, GPU_LIMIT), null);
});
