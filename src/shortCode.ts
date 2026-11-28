import type { RibbonSettings } from "./types.js";

const PREFIX = "s1.";

/**
 * What an s1 code is read against: it stores only the settings that differ
 * from these. They are Blue Hour's values when the format shipped, written out
 * so that a later tune of Blue Hour cannot change what existing codes mean.
 * Never edit them: a new base needs a new prefix.
 */
export const S1_BASE: Readonly<RibbonSettings> = Object.freeze({
  threads: 56, lineWidth: 1.1, width: 0.2, amplitude: 0.2, noiseSize: 1.2,
  noiseDetail: 3, twist: 1.1, turbulence: 0.08, turbulenceSize: 1, curvature: 0,
  speed: 0.2, motion: "evolve", noiseType: "perlin",
  tilt: 0, turn: 0, roll: 0, distance: 1, height: 0.62,
  aperture: 0.15, focus: 0, blades: 2, bladeRotation: 0,
  palette: "custom", background: "#121315", colorStops: Object.freeze(["#86a6dc", "#ffffff"]),
  iridescence: 0, intensity: 1, glow: 0.7, response: "punchy",
  blur: "none", blurRadius: 14, bokehBoost: 0.6, grain: 0, grainSize: 1.3,
});

const invalid = (): TypeError => new TypeError("senja: invalid code");

const sameValue = (a: unknown, b: unknown): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((item, i) => item === b[i])
    : a === b;

export function isShortCode(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encodeSettings(settings: RibbonSettings): string {
  const base = S1_BASE as unknown as Record<string, unknown>;
  const diff: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (!sameValue(value, base[key])) diff[key] = value;
  }
  const bytes = new TextEncoder().encode(JSON.stringify(diff));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64url = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return PREFIX + base64url;
}

/** The settings a code stores: the differences from S1_BASE. */
export function decodeSettings(code: string): Partial<RibbonSettings> {
  if (!isShortCode(code)) throw invalid();
  const payload = code.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]*$/.test(payload)) throw invalid();
  try {
    const binary = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (typeof json !== "object" || json === null || Array.isArray(json)) throw invalid();
    return json as Partial<RibbonSettings>;
  } catch {
    throw invalid();
  }
}
