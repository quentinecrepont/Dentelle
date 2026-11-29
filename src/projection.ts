import type { RibbonSettings } from "./types.js";

/** 1 / tan(20°): 40° vertical field. */
export const FOCAL = 2.7474774;
/** Aspect ratio the noise is scaled for. */
export const REF_ASPECT = 16 / 9;
/**
 * The longest ribbon, and the default, in block widths at distance 1: its ends
 * sit one block width outside each edge, so turned ribbons still cross the block.
 */
export const FULL_LENGTH = 3;
/** tan(37.5°): the horizontal field is capped at 75°. */
export const TAN_HALF_MAX_HFOV = 0.76732699;

/** Focal length for a block aspect ratio: 40° vertical, horizontal capped at 75°. */
export function focalLength(aspect: number): number {
  return Math.max(FOCAL, aspect / TAN_HALF_MAX_HFOV);
}

type FocusSettings = Pick<
  RibbonSettings,
  "distance" | "turn" | "roll" | "tilt" | "amplitude" | "width" | "turbulence" | "ribbonLength" | "focus"
>;

/**
 * Depths of the nearest and farthest visible parts of the ribbon. `reach` is
 * the share of each half of the ribbon that counts, `thickness` the share of
 * its extreme thickness added on each side.
 */
function depthRange(
  s: FocusSettings,
  aspect: number,
  reach: number,
  thickness: number,
): { near: number; far: number } {
  const f = focalLength(aspect);
  const D = s.distance * f;
  const t = (s.turn * Math.PI) / 180;
  const r = (s.roll * Math.PI) / 180;
  const tilt = (s.tilt * Math.PI) / 180;
  const st = Math.sin(t), ct = Math.cos(t), cr = Math.cos(r);
  // At distance 1, half the block is `aspect` wide: half the ribbon is `ribbonLength` times that.
  const L = s.ribbonLength * aspect * reach;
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
  const thick = thickness * (Math.abs(Math.sin(tilt)) * ey + Math.abs(Math.cos(tilt)) * ez);
  const near = Math.max(0.1, Math.min(d1, d2) - thick);
  const far = Math.max(d1, d2) + thick;
  return { near, far };
}

/** Depth of the focal plane: -1 is the nearest visible part of the ribbon, 1 the farthest. */
export function focusDepth(s: FocusSettings, aspect: number): number {
  // The ends fade out: 0.76 of each half stays clear of the default fade. Most
  // threads stay close to the ribbon's axis: a quarter of the extreme
  // thickness keeps -1 and 1 on visible threads, not in front of them.
  const { near, far } = depthRange(s, aspect, 0.76, 0.25);
  return near + (s.focus * 0.5 + 0.5) * (far - near);
}

/**
 * How far the sharp zone reaches on each side of the focal plane. At
 * `focusRange` 1 it takes in the whole visible ribbon, its ends and outermost
 * threads included, wherever the focus sits.
 */
export function focusZone(s: FocusSettings & Pick<RibbonSettings, "focusRange">, aspect: number): number {
  const focus = focusDepth(s, aspect);
  const { near, far } = depthRange(s, aspect, 1, 1);
  return s.focusRange * Math.max(focus - near, far - focus);
}
