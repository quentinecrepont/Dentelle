// Settings logic for the playground. Pure: no DOM. Mirrors the library's own
// checks (src/settings.ts) so anything createRibbon accepts opens here.
import { encodeSettings, decodeSettings, ribbonPresets } from "./dentelle.js";

/** @typedef {"blue-hour" | "nacreous-cloud" | "afterglow"} StartingId */
/** @typedef {Record<string, any>} RibbonSettings */
/** @typedef {{ settings: RibbonSettings, free: [string, string] }} Working */

/** @type {ReadonlyArray<{ id: StartingId, label: string, hint: string, free: readonly [string, string] }>} */
export const STARTING_POINTS = Object.freeze([
  { id: "blue-hour", label: "Blue Hour", hint: "White-blue threads that twist", free: Object.freeze(["#86a6dc", "#ffffff"]) },
  { id: "nacreous-cloud", label: "Nacreous Cloud", hint: "Light and iridescent, like nacreous clouds", free: Object.freeze(["#8fb8ff", "#ff9fc6"]) },
  { id: "afterglow", label: "Afterglow", hint: "The glow that follows the sunset", free: Object.freeze(["#ff5a1f", "#a9c4ff"]) },
]);

/** The library's option order. @type {readonly string[]} */
export const KEYS = Object.freeze(Object.keys(ribbonPresets["blue-hour"]));

/** Equal to RANGES in the library's src/settings.ts. */
export const RANGES = Object.freeze({
  threads: { min: 1, max: 200, integer: true },
  lineWidth: { min: 0.5, max: 6 },
  width: { min: 0, max: 0.8 },
  amplitude: { min: 0, max: 0.8 },
  noiseSize: { min: 0.2, max: 4 },
  noiseDetail: { min: 1, max: 5, integer: true },
  twist: { min: 0, max: 3 },
  turbulence: { min: 0, max: 1.5 },
  turbulenceSize: { min: 0.2, max: 4 },
  curvature: { min: -1, max: 1 },
  ribbonLength: { min: 0.3, max: 3 },
  endFade: { min: 0, max: 1 },
  speed: { min: -1, max: 1 },
  tilt: { min: -85, max: 85 },
  turn: { min: -80, max: 80 },
  roll: { min: -45, max: 45 },
  distance: { min: 0.3, max: 2.5 },
  height: { min: 0.15, max: 0.85 },
  aperture: { min: 0, max: 1 },
  focus: { min: -1, max: 1 },
  focusRange: { min: 0, max: 1 },
  blades: { min: 2, max: 9, integer: true },
  bladeRotation: { min: 0, max: 60 },
  iridescence: { min: 0, max: 1 },
  colorMix: { min: 0, max: 1 },
  intensity: { min: 0.1, max: 3 },
  glow: { min: 0, max: 2 },
  blurRadius: { min: 0, max: 150 },
  bokehBoost: { min: 0, max: 1 },
  grain: { min: 0, max: 1 },
  grainSize: { min: 1, max: 4 },
});

export const CHOICES = Object.freeze({
  motion: Object.freeze(["slide", "evolve", "both"]),
  noiseType: Object.freeze(["perlin", "simplex", "value", "cellular"]),
  palette: Object.freeze(["custom"]),
  blur: Object.freeze(["none", "gaussian", "bokeh"]),
  response: Object.freeze(["soft", "punchy"]),
});

/** @type {readonly string[]} */
export const AFTERGLOW_STOPS = Object.freeze([...ribbonPresets.afterglow.colorStops]);

/** A fresh mutable copy of a library preset. @returns {RibbonSettings} */
function copyOf(preset) {
  return { ...preset, colorStops: [...preset.colorStops] };
}

/** @param {StartingId} id @returns {RibbonSettings} */
export function startingSettings(id) {
  return copyOf(ribbonPresets[id]);
}

/** "#rgb" or "#rrggbb", any letter case, spaces around: lower-case "#rrggbb", or null. */
export function hexOrNull(value) {
  if (typeof value !== "string") return null;
  const match = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1].length === 3 ? [...match[1]].map((c) => c.repeat(2)).join("") : match[1];
  return `#${hex.toLowerCase()}`;
}

/**
 * The library's checks. Null or undefined values count as missing,
 * like the library's `??`, and take their value from `base` (Blue Hour unless
 * given, which must be complete settings). Other keys are ignored, as the
 * library ignores them, whatever their value: a saved entry, link or file
 * that holds an option a later version dropped still opens. Returns a new
 * complete object, or null.
 * @param {unknown} input @param {RibbonSettings} [base] @returns {RibbonSettings | null}
 */
export function checkSettings(input, base = ribbonPresets["blue-hour"]) {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const given = /** @type {Record<string, any>} */ (input);
  const out = {};
  for (const key of KEYS) {
    const value = given[key] ?? base[key];
    if (key in RANGES) {
      if (typeof value !== "number" || !Number.isFinite(value)) return null;
      const { min, max, integer } = RANGES[key];
      const clamped = Math.min(Math.max(value, min), max);
      out[key] = integer ? Math.round(clamped) : clamped;
    } else if (key in CHOICES) {
      if (typeof value !== "string" || !CHOICES[key].includes(value)) return null;
      out[key] = value;
    } else if (key === "background") {
      const hex = hexOrNull(value);
      if (hex === null) return null;
      out[key] = hex;
    } else if (key === "colorStops") {
      if (!Array.isArray(value) || value.length < 2 || value.length > 6) return null;
      const stops = value.map(hexOrNull);
      if (stops.includes(null)) return null;
      out[key] = stops;
    } else {
      return null;
    }
  }
  return out;
}

/** @param {RibbonSettings} settings */
export function toCode(settings) {
  return encodeSettings(settings);
}

/** @param {string} code @returns {RibbonSettings | null} */
export function fromCode(code) {
  try {
    return checkSettings(decodeSettings(code));
  } catch {
    return null;
  }
}

const sameValue = (a, b) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((item, i) => item === b[i])
    : a === b;

/** @returns {string[]} keys that differ, in KEYS order */
export function differingKeys(a, b) {
  return KEYS.filter((key) => !sameValue(a[key], b[key]));
}

export function sameSettings(a, b) {
  return differingKeys(a, b).length === 0;
}

/** @param {RibbonSettings} settings @param {StartingId} [prefer] @returns {StartingId} */
export function closestStartingPoint(settings, prefer) {
  let best = STARTING_POINTS[0].id;
  let bestCount = Infinity;
  for (const { id } of STARTING_POINTS) {
    const count = differingKeys(settings, ribbonPresets[id]).length;
    if (count < bestCount || (count === bestCount && id === prefer)) {
      best = id;
      bestCount = count;
    }
  }
  return best;
}

/** @returns {"free" | "afterglow"} */
export function colorMode(settings) {
  return sameValue(settings.colorStops, AFTERGLOW_STOPS) ? "afterglow" : "free";
}

/** @param {[string, string]} fallback @returns {[string, string]} */
export function freeColorsOf(settings, fallback) {
  if (colorMode(settings) === "afterglow") return [fallback[0], fallback[1]];
  const stops = settings.colorStops;
  return [stops[0], stops[stops.length - 1]];
}

/** @param {Working} state @param {"free" | "afterglow"} mode @returns {Working} */
export function withColorMode(state, mode) {
  // state.free is what the entry remembers; switching modes never reads the stops.
  const free = [state.free[0], state.free[1]];
  const colorStops = mode === "afterglow" ? [...AFTERGLOW_STOPS] : [...free];
  return { settings: { ...state.settings, colorStops }, free };
}

/**
 * Outside Afterglow, the two free colors become the stops. On Afterglow the
 * edge colors are dimmed: a change is only remembered for when Free comes
 * back, and the stops stay Afterglow's.
 * @param {Working} state @param {0 | 1} index @param {string} hex @returns {Working}
 */
export function withFreeColor(state, index, hex) {
  const free = freeColorsOf(state.settings, state.free);
  free[index] = hex;
  const colorStops = colorMode(state.settings) === "afterglow" ? [...AFTERGLOW_STOPS] : [...free];
  return { settings: { ...state.settings, colorStops }, free };
}

/** The library's own condition (src/createRibbon.ts). */
export function isStill(settings) {
  return settings.speed === 0 && settings.iridescence === 0 && settings.grain === 0;
}
