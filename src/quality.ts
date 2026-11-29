import type { RibbonQuality } from "./types.js";

/** What one notch of quality costs. Level 0 is the best, the last the cheapest. */
export interface QualityLevel {
  /** Highest pixel ratio of the internal render, never above the screen's own. */
  resolution: number;
  /**
   * Highest pixel ratio of the output (the block's canvas, its film response
   * and grain). Without it, the output follows the screen's own.
   */
  maxOutputRatio?: number;
  /** Depth of field, halo and whole-image blur at half the internal resolution. */
  halfResPost: boolean;
  /** Samples per lens blur in the depth of field pass (at most 80). */
  lensSamples: number;
  /** Segments per thread. */
  segments: number;
}

export const QUALITY_LEVELS: readonly Readonly<QualityLevel>[] = Object.freeze([
  Object.freeze({ resolution: 1.5, halfResPost: false, lensSamples: 80, segments: 720 }),
  Object.freeze({ resolution: 1.25, halfResPost: false, lensSamples: 64, segments: 600 }),
  Object.freeze({ resolution: 1, halfResPost: true, lensSamples: 48, segments: 480 }),
  // On a 3x phone screen, the output then draws 4/9 of the pixels.
  Object.freeze({ resolution: 0.85, maxOutputRatio: 2, halfResPost: true, lensSamples: 32, segments: 360 }),
]);

/** The level a fixed quality mode stays on, or null when it adapts ("auto"). */
export function fixedLevel(mode: RibbonQuality): number | null {
  switch (mode) {
    case "high":
      return 0;
    case "medium":
      return 2;
    case "low":
      return 3;
    default:
      return null;
  }
}
