import { ribbonPresets } from "./presets.js";
import type { NumericKey, RibbonSettings } from "./types.js";

export const DEFAULT_SETTINGS: Readonly<RibbonSettings> = ribbonPresets["blue-hour"];

type Range = { min: number; max: number; integer?: true };

export const RANGES: Readonly<Record<NumericKey, Range>> = Object.freeze({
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

const MOTIONS = ["slide", "evolve", "both"] as const;
const NOISE_TYPES = ["perlin", "simplex", "value", "cellular"] as const;
const PALETTES = ["custom"] as const;
const BLURS = ["none", "gaussian", "bokeh"] as const;
const RESPONSES = ["soft", "punchy"] as const;
const ATTACHMENTS = ["scroll", "fixed"] as const;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/** NaN and infinite values would reach the shader and break the ribbon. */
export function requireFiniteNumber(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`dentelle: "${name}" must be a finite number (${String(value)})`);
  }
  return value;
}

export function normalizeHexColor(name: string, value: unknown): string {
  const match = typeof value === "string"
    ? /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim())
    : null;
  if (!match?.[1]) {
    throw new TypeError(`dentelle: "${name}" must be a hex color like #rrggbb (${String(value)})`);
  }
  const hex = match[1].length === 3
    ? [...match[1]].map((character) => character.repeat(2)).join("")
    : match[1];
  return `#${hex.toLowerCase()}`;
}

function requireOneOf<T extends string>(name: string, value: unknown, allowed: readonly T[]): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  const list = allowed.map((entry) => `"${entry}"`).join(", ");
  throw new TypeError(`dentelle: "${name}" must be one of ${list} (${String(value)})`);
}

function resolveColorStops(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 6) {
    throw new TypeError(`dentelle: "colorStops" must be an array of 2 to 6 hex colors`);
  }
  return Object.freeze(value.map((color) => normalizeHexColor("colorStops", color)));
}

export function resolvePreset(name: string): Readonly<RibbonSettings> {
  // Not Object.hasOwn: Safari 15.0 to 15.3 have WebGL2 but not that method.
  if (!Object.prototype.hasOwnProperty.call(ribbonPresets, name)) {
    const valid = Object.keys(ribbonPresets).map((key) => `"${key}"`).join(", ");
    throw new TypeError(`dentelle: unknown preset "${String(name)}", expected one of ${valid}`);
  }
  return ribbonPresets[name as keyof typeof ribbonPresets];
}

/**
 * Resolves every setting, using `base` for options left undefined. Numbers are
 * clamped to their range; anything invalid throws before anything is applied.
 * The result is frozen: settings only change through a new resolve.
 */
export function resolveSettings(
  options: Partial<RibbonSettings>,
  base: Readonly<RibbonSettings>,
): Readonly<RibbonSettings> {
  const number = (name: NumericKey): number => {
    const { min, max, integer } = RANGES[name];
    const value = clamp(requireFiniteNumber(name, options[name] ?? base[name]), min, max);
    return integer ? Math.round(value) : value;
  };

  return Object.freeze({
    threads: number("threads"),
    lineWidth: number("lineWidth"),
    width: number("width"),
    amplitude: number("amplitude"),
    noiseSize: number("noiseSize"),
    noiseDetail: number("noiseDetail"),
    twist: number("twist"),
    turbulence: number("turbulence"),
    turbulenceSize: number("turbulenceSize"),
    curvature: number("curvature"),
    ribbonLength: number("ribbonLength"),
    endFade: number("endFade"),
    speed: number("speed"),
    motion: requireOneOf("motion", options.motion ?? base.motion, MOTIONS),
    noiseType: requireOneOf("noiseType", options.noiseType ?? base.noiseType, NOISE_TYPES),
    tilt: number("tilt"),
    turn: number("turn"),
    roll: number("roll"),
    distance: number("distance"),
    height: number("height"),
    aperture: number("aperture"),
    focus: number("focus"),
    focusRange: number("focusRange"),
    blades: number("blades"),
    bladeRotation: number("bladeRotation"),
    palette: requireOneOf("palette", options.palette ?? base.palette, PALETTES),
    background: normalizeHexColor("background", options.background ?? base.background),
    colorStops: resolveColorStops(options.colorStops ?? base.colorStops),
    iridescence: number("iridescence"),
    colorMix: number("colorMix"),
    intensity: number("intensity"),
    glow: number("glow"),
    response: requireOneOf("response", options.response ?? base.response, RESPONSES),
    blur: requireOneOf("blur", options.blur ?? base.blur, BLURS),
    blurRadius: number("blurRadius"),
    bokehBoost: number("bokehBoost"),
    grain: number("grain"),
    grainSize: number("grainSize"),
    attachment: requireOneOf("attachment", options.attachment ?? base.attachment, ATTACHMENTS),
  });
}
