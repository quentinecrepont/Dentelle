/** Frame interval of a 60 Hz display, used as the reference for all thresholds. */
const REFERENCE_INTERVAL_MS = 1_000 / 60;
const SLOW_FRAME_MS = 24;
const POOR_P95_MS = 28;
/** A sample this slow steps down without waiting for a second poor one. */
const VERY_POOR_P95_MS = 2 * POOR_P95_MS;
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
  /** Frame interval treated as normal. It rises when a slowdown is outside Senja's control. */
  baselineIntervalMs: number;
  probe: QualityProbe | null;
  /** The level the last step up went to, until the level steps down again. */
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
 * Slow frames do not always come from Senja: power-saving modes cap the
 * browser at 30 Hz, and the page itself can be busy. Before lowering quality,
 * the lowest level is tested for one sample. If frames do not get faster,
 * the previous level returns and the measured cadence becomes the new normal.
 *
 * Two poor samples start that check, one step down. A sample in between
 * that is neither poor nor stable keeps the count; only a stable one resets
 * it. A very poor sample, over twice the poor threshold with most frames
 * slow, starts it at once, and from level 0 it steps down two levels.
 *
 * A level that fails right after a step up to it is not retried at once:
 * each such failure doubles the stable samples needed to try it again (5, 10,
 * 20, 40, then 60 at most). It is always tried again in the end, so quality
 * recovers if the device gets faster.
 */
export function evaluateQualitySample(
  state: Readonly<AdaptiveQualityState>,
  frameIntervals: readonly number[],
  maxLevel: number,
): AdaptiveQualityState {
  if (frameIntervals.length === 0) return { ...state };

  const frameTimeP95 = percentile(frameIntervals, 0.95);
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
  const isVeryPoor = frameTimeP95 > VERY_POOR_P95_MS * scale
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
    // Senja was the cause: keep the step down from the original level. If
    // that level had just been stepped up to, wait longer before the next try.
    const failedAfterStepUp = state.steppedUpTo === fromLevel;
    return {
      ...state,
      level: state.probe.toLevel,
      poorSamples: 0,
      stableSamples: 0,
      baselineIntervalMs: baseline,
      probe: null,
      steppedUpTo: null,
      stableSamplesNeeded: failedAfterStepUp
        ? {
          ...state.stableSamplesNeeded,
          [fromLevel]: Math.min(2 * stableSamplesToReach(state, fromLevel), MAX_STABLE_SAMPLE_COUNT),
        }
        : state.stableSamplesNeeded,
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
