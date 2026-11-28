import type { RibbonSettings } from "./types.js";

/** 1 / tan(20°): 40° vertical field. */
export const FOCAL = 2.7474774;
/** Aspect ratio the noise is scaled for. */
export const REF_ASPECT = 16 / 9;
/** Ribbon half-length, in page widths. */
export const HALF_LENGTH = 3;
/** tan(37.5°): the horizontal field is capped at 75°. */
export const TAN_HALF_MAX_HFOV = 0.76732699;

/** Focal length for a block aspect ratio: 40° vertical, horizontal capped at 75°. */
export function focalLength(aspect: number): number {
  return Math.max(FOCAL, aspect / TAN_HALF_MAX_HFOV);
}

type FocusSettings = Pick<
  RibbonSettings,
  "distance" | "turn" | "roll" | "tilt" | "amplitude" | "width" | "turbulence" | "focus"
>;

/** Depth of the focal plane: -1 is the nearest visible part of the ribbon, 1 the farthest. */
export function focusDepth(s: FocusSettings, aspect: number): number {
  const f = focalLength(aspect);
  const D = s.distance * f;
  const t = (s.turn * Math.PI) / 180;
  const r = (s.roll * Math.PI) / 180;
  const tilt = (s.tilt * Math.PI) / 180;
  const st = Math.sin(t), ct = Math.cos(t), cr = Math.cos(r);
  const L = HALF_LENGTH * aspect * 0.76;
  const edge = (sign: number): number => {
    const den = f * ct * cr - sign * aspect * st;
    let u = den > 1e-4 ? (sign * aspect * D) / den : sign * L;
    u = Math.max(-L, Math.min(L, u));
    if (D + u * st < 0.1) u = (0.1 - D) / st;
    return D + u * st;
  };
  const d1 = edge(-1), d2 = edge(1);
  const ey = s.amplitude + s.width + 0.25 * s.turbulence;
  const ez = 0.7 * s.amplitude + s.width + 0.25 * s.turbulence;
  // Most threads stay close to the ribbon's axis: a quarter of the extreme
  // thickness keeps -1 and 1 on visible threads, not in front of them.
  const thick = 0.25 * (Math.abs(Math.sin(tilt)) * ey + Math.abs(Math.cos(tilt)) * ez);
  const near = Math.max(0.1, Math.min(d1, d2) - thick);
  const far = Math.max(d1, d2) + thick;
  return near + (s.focus * 0.5 + 0.5) * (far - near);
}
