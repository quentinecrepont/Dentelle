/** A size in device pixels, and how many of them make one CSS pixel. */
export interface PixelSize {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

/** The two sizes of one frame of a block. */
export interface RenderSize {
  /** The block's canvas, at the screen's pixel ratio or the level's cap: what the output pass draws. */
  readonly output: PixelSize;
  /** The render targets of the threads, lens and halo: the quality level's resolution. */
  readonly internal: PixelSize;
}

/** Pixel budget of the render targets: a 4K frame. */
export const MAX_RENDER_AREA = 3840 * 2160;
/** Pixel budget of the block's canvas: two 4K frames. */
export const MAX_OUTPUT_AREA = 2 * MAX_RENDER_AREA;
/** Highest pixel ratio used, whatever the screen's. */
const MAX_PIXEL_RATIO = 3;
/** Absorbs the rounding error of a scaled side that lands on a whole pixel. */
const EPSILON = 1e-6;

/**
 * `width` × `height` CSS pixels at `ratio` device pixels each, scaled down
 * evenly when a side would pass `maxSide` or the area `maxArea`.
 */
function fit(width: number, height: number, ratio: number, maxSide: number, maxArea: number): PixelSize {
  const w = width * ratio;
  const h = height * ratio;
  const shrink = Math.min(maxSide / w, maxSide / h, Math.sqrt(maxArea / (w * h)));
  if (shrink >= 1) {
    return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)), scale: ratio };
  }
  const scale = ratio * shrink;
  const side = (length: number): number =>
    Math.min(maxSide, Math.max(1, Math.floor(length * scale + EPSILON)));
  return { width: side(width), height: side(height), scale };
}

/**
 * The device-pixel sizes of a `width` × `height` CSS-pixel block. The output
 * follows the screen's pixel ratio, at most the quality level's
 * `maxOutputRatio`, the internal render the level's `resolution`, never above
 * the output's. Each side stays within `maxSide`, the GPU's limit, and each
 * area within its budget: a block too large for them renders softer instead
 * of failing. Null when the block has no area.
 */
export function renderSize(
  width: number,
  height: number,
  devicePixelRatio: number,
  resolution: number,
  maxSide: number,
  maxOutputRatio: number = MAX_PIXEL_RATIO,
): RenderSize | null {
  const screen = Math.min(MAX_PIXEL_RATIO, maxOutputRatio, devicePixelRatio || 1);
  if (Math.round(width * screen) < 1 || Math.round(height * screen) < 1) return null;
  const output = fit(width, height, screen, maxSide, MAX_OUTPUT_AREA);
  const internal = fit(width, height, Math.min(resolution, output.scale), maxSide, MAX_RENDER_AREA);
  return { output, internal };
}
