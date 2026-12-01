/** Frame interval of a 60 Hz display, used as the reference for all thresholds. */
const REFERENCE_INTERVAL_MS = 1_000 / 60;
/**
 * A frame interval over this is slow. A 60, 90 or 120 Hz screen frame is well
 * under it, while a ProMotion screen dropping to 40 Hz is over it: 25 ms,
 * which Safari often reports as 22 to 24 ms.
 */
const SLOW_FRAME_MS = 21;
const POOR_P95_MS = 28;
/**
 * A sample with a median interval over this, under about 37 frames per
 * second, steps down without waiting for a second poor one.
 */
const VERY_POOR_MEDIAN_MS = 1.6 * REFERENCE_INTERVAL_MS;
/**
 * Share of slow frames a very poor sample also needs: a device that is slow,
 * not a few long tasks (a page load, a route change) in a smooth second.
 */
const VERY_POOR_SLOW_SHARE = 0.5;
const STABLE_P95_MS = 20;
const POOR_SLOW_SHARE = 0.18;
const STABLE_SLOW_SHARE = 0.05;
const POOR_SAMPLE_COUNT = 2;
const STABLE_SAMPLE_COUNT = 5;
/** A level that keeps failing is tried again at most once per this many stable samples. */
const MAX_STABLE_SAMPLE_COUNT = 60;
const PROBE_MIN_IMPROVEMENT = 0.15;

export interface QualityProbe {
  /** Level to return to if the lowest level does not help. */
  fromLevel: number;
  /** Level to keep if it does. */
  toLevel: number;
  /** Frame-time P95 measured just before the probe. */
  frameTimeP95Ms: number;
}

export interface AdaptiveQualityState {
  level: number;
  poorSamples: number;
  stableSamples: number;
  /** Frame interval treated as normal. It rises when a slowdown is outside Dentelle's control. */
  baselineIntervalMs: number;
  probe: QualityProbe | null;
  /**
   * The level the last step up went to, until the level steps down again or
   * holds for STABLE_SAMPLE_COUNT stable samples in a row: the step up held.
   */
  steppedUpTo: number | null;
  /**
   * Stable samples needed to step up to a level, by level, when that level
   * failed right after a step up. Others need STABLE_SAMPLE_COUNT.
   */
  stableSamplesNeeded: Readonly<Record<number, number>>;
}

export const INITIAL_ADAPTIVE_QUALITY: Readonly<AdaptiveQualityState> =
  Object.freeze({
    level: 0,
    poorSamples: 0,
    stableSamples: 0,
    baselineIntervalMs: REFERENCE_INTERVAL_MS,
    probe: null,
    steppedUpTo: null,
    stableSamplesNeeded: Object.freeze({}),
  });

const stableSamplesToReach = (state: Readonly<AdaptiveQualityState>, level: number): number =>
  state.stableSamplesNeeded[level] ?? STABLE_SAMPLE_COUNT;

export function percentile(values: readonly number[], ratio: number): number {
  const sortedValues = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sortedValues.length - 1,
    Math.floor(sortedValues.length * ratio),
  );
  return sortedValues[index] ?? 0;
}

/**
 * Updates the adaptive quality level from one sample of frame intervals.
 *
 * Slow frames do not always come from Dentelle: power-saving modes cap the
 * browser at 30 Hz, and the page itself can be busy. Before lowering quality,
 * the lowest level is tested for one sample. If frames do not get faster,
 * the previous level returns and the measured cadence becomes the new normal.
 *
 * Two poor samples start that check, one step down. A sample in between
 * that is neither poor nor stable keeps the count; only a stable one resets
 * it. A very poor sample, under about 37 frames per second with most frames
 * slow, starts it at once, and from level 0 it steps down two levels.
 *
 * All thresholds scale with the tolerated baseline: against a 30 Hz cadence
 * already accepted, a frame is slow over 42 ms, not 21.
 *
 * A level just reached by a step up goes back to the level below after one
 * poor sample, with no check: that level kept up just before. Nor is it
 * retried at once: each such failure doubles the stable samples needed to try
 * it again (5, 10, 20, 40, then 60 at most). It is always tried again in the
 * end, so quality recovers if the device gets faster. After 5 stable samples
 * in a row the step up has held: a later poor sample, such as long tasks from
 * the page, takes the usual path and does not double the wait.
 */
export function evaluateQualitySample(
  state: Readonly<AdaptiveQualityState>,
  frameIntervals: readonly number[],
  maxLevel: number,
): AdaptiveQualityState {
  if (frameIntervals.length === 0) return { ...state };

  const frameTimeP95 = percentile(frameIntervals, 0.95);
  const frameTimeMedian = percentile(frameIntervals, 0.5);
  // A tolerated slowdown fades as soon as frames get faster again.
  const baseline = Math.max(
    REFERENCE_INTERVAL_MS,
    Math.min(state.baselineIntervalMs, frameTimeP95),
  );
  const scale = baseline / REFERENCE_INTERVAL_MS;
  const slowFrames = frameIntervals.filter(
    (interval) => interval > SLOW_FRAME_MS * scale,
  ).length;
  const slowShare = slowFrames / frameIntervals.length;
  const isPoor = frameTimeP95 > POOR_P95_MS * scale
    || slowShare > POOR_SLOW_SHARE;
  const isVeryPoor = frameTimeMedian > VERY_POOR_MEDIAN_MS * scale
    && slowShare > VERY_POOR_SLOW_SHARE;
  const isStable = frameTimeP95 < STABLE_P95_MS * scale
    && slowShare < STABLE_SLOW_SHARE;

  if (state.probe) {
    const { fromLevel } = state.probe;
    const improved = !isPoor
      || frameTimeP95
        <= state.probe.frameTimeP95Ms * (1 - PROBE_MIN_IMPROVEMENT);
    if (!improved) {
      // The browser or the page is the cause: restore the level.
      return {
        ...state,
        level: fromLevel,
        poorSamples: 0,
        stableSamples: 0,
        baselineIntervalMs: Math.max(baseline, frameTimeP95),
        probe: null,
      };
    }
    // Dentelle was the cause: keep the step down from the original level.
    return {
      ...state,
      level: state.probe.toLevel,
      poorSamples: 0,
      stableSamples: 0,
      baselineIntervalMs: baseline,
      probe: null,
      steppedUpTo: null,
    };
  }

  // A level just stepped up to that runs late goes straight back: the level
  // below kept up a moment ago, so there is nothing to check. The next try
  // waits twice as long. This comes first, so no probe starts from such a level.
  if (isPoor && state.steppedUpTo === state.level && state.level < maxLevel) {
    return {
      ...state,
      level: state.level + 1,
      poorSamples: 0,
      stableSamples: 0,
      baselineIntervalMs: baseline,
      probe: null,
      steppedUpTo: null,
      stableSamplesNeeded: {
        ...state.stableSamplesNeeded,
        [state.level]: Math.min(2 * stableSamplesToReach(state, state.level), MAX_STABLE_SAMPLE_COUNT),
      },
    };
  }

  // A borderline sample, neither poor nor stable, keeps the count.
  const poorSamples = isPoor ? state.poorSamples + 1 : isStable ? 0 : state.poorSamples;
  const stableSamples = isStable ? state.stableSamples + 1 : 0;

  if ((isVeryPoor || poorSamples >= POOR_SAMPLE_COUNT) && state.level < maxLevel) {
    const steps = isVeryPoor && state.level === 0 ? 2 : 1;
    return {
      ...state,
      level: maxLevel,
      poorSamples: 0,
      stableSamples: 0,
      baselineIntervalMs: baseline,
      probe: {
        fromLevel: state.level,
        toLevel: Math.min(state.level + steps, maxLevel),
        frameTimeP95Ms: frameTimeP95,
      },
    };
  }

  if (state.level > 0 && stableSamples >= stableSamplesToReach(state, state.level - 1)) {
    return {
      ...state,
      level: state.level - 1,
      poorSamples: 0,
      stableSamples: 0,
      baselineIntervalMs: baseline,
      probe: null,
      steppedUpTo: state.level - 1,
    };
  }

  return {
    ...state,
    poorSamples,
    stableSamples,
    baselineIntervalMs: baseline,
    probe: null,
    // Enough stable samples at a level stepped up to: the step up held.
    steppedUpTo: stableSamples >= STABLE_SAMPLE_COUNT ? null : state.steppedUpTo,
  };
}

/**
 * Drops partial samples. A probe cut short returns to its original level.
 * What the level history taught (back-off, step ups) is kept.
 */
export function interruptQualitySampling(
  state: Readonly<AdaptiveQualityState>,
): AdaptiveQualityState {
  return {
    ...state,
    level: state.probe ? state.probe.fromLevel : state.level,
    poorSamples: 0,
    stableSamples: 0,
    probe: null,
  };
}
