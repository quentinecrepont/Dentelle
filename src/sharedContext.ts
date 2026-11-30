import { createPrograms, RendererError, type Programs } from "./renderer.js";

/** The one WebGL2 context of the page, and what was built on it. */
export interface Surface {
  readonly gl: WebGL2RenderingContext;
  /**
   * Rebuilt after a context restore. Null when the context was lost while
   * they were first built: they build at the restore.
   */
  programs: Programs | null;
  /** True when float render targets are enabled. Checked again after a restore. */
  hdr: boolean;
  /**
   * The longest side a render target, a viewport or the drawing buffer can
   * have on this GPU, in pixels. Read again after a restore.
   */
  maxSide: number;
  readonly canvas: HTMLCanvasElement;
}

/** "failed": the context came back but its programs could not be rebuilt. */
export type SurfaceEvent = "lost" | "restored" | "failed";

interface Shared {
  surface: Surface;
  references: number;
  /** Set when a restore could not rebuild the programs: never handed out again. */
  failed: boolean;
  detach: () => void;
}

let shared: Shared | null = null;
const listeners = new Set<(event: SurfaceEvent) => void>();

// Every pass draws into its own render target: the drawing buffer needs no
// depth or stencil buffer, which would take memory the size of the canvas.
// The output pass writes opaque pixels, so premultiplied alpha changes none of
// them, and iOS copies a premultiplied buffer into the block's canvas much
// faster (60 frames/s instead of 43 for a 1320 × 4800 block on an iPhone).
const CONTEXT_OPTIONS: WebGLContextAttributes = {
  antialias: false,
  premultipliedAlpha: true,
  depth: false,
  stencil: false,
};
/** WebGL2 guarantees at least this for each size limit that maxSideOf reads. */
const MIN_GUARANTEED_SIDE = 2048;

function loseContext(gl: WebGL2RenderingContext): void {
  gl.getExtension("WEBGL_lose_context")?.loseContext();
}

/** The smallest of the texture, viewport and renderbuffer size limits. */
function maxSideOf(gl: WebGL2RenderingContext): number {
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null;
  const limits = [
    gl.getParameter(gl.MAX_TEXTURE_SIZE) as unknown,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as unknown,
    viewport?.[0],
    viewport?.[1],
  ].filter((limit): limit is number => typeof limit === "number" && limit > 0);
  return limits.length > 0 ? Math.min(...limits) : MIN_GUARANTEED_SIDE;
}

function build(gl: WebGL2RenderingContext): Pick<Surface, "programs" | "hdr" | "maxSide"> {
  // Asking for the extension is what enables float render targets.
  const hdr = gl.getExtension("EXT_color_buffer_float") !== null;
  return { programs: createPrograms(gl), hdr, maxSide: maxSideOf(gl) };
}

function notify(event: SurfaceEvent): void {
  for (const listener of [...listeners]) listener(event);
}

/**
 * Takes a share of the page's WebGL2 context, creating it on the first call.
 * Returns null without WebGL2. Throws a RendererError when the programs do not
 * build, after freeing the context. When the context was lost during that
 * build, it returns the surface, lost and without programs: the restore
 * builds them.
 */
export function acquireSurface(): Surface | null {
  if (shared) {
    // A dead surface goes away once its last holder releases it; until then
    // newcomers use the CSS fallback.
    if (shared.failed) return null;
    shared.references += 1;
    return shared.surface;
  }

  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", CONTEXT_OPTIONS);
  if (!gl) return null;

  let built: Pick<Surface, "programs" | "hdr" | "maxSide">;
  try {
    built = build(gl);
  } catch (error) {
    // A loss made the build fail, not the programs: its "lost" then
    // "restored" events come next, and the restore builds them.
    if (!(error instanceof RendererError && gl.isContextLost())) {
      loseContext(gl);
      throw error;
    }
    built = { programs: null, hdr: false, maxSide: MIN_GUARANTEED_SIDE };
  }
  const surface: Surface = { gl, canvas, ...built };

  const onLost = (event: Event): void => {
    // Without this the browser never restores the context.
    event.preventDefault();
    notify("lost");
  };
  const onRestored = (): void => {
    // Lost again before this event ran: building now would fail for good,
    // and the next restore comes with its own event.
    if (gl.isContextLost()) return;
    try {
      Object.assign(surface, build(gl));
    } catch (error) {
      if (!(error instanceof RendererError)) throw error;
      if (shared) shared.failed = true;
      notify("failed");
      return;
    }
    notify("restored");
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  shared = {
    surface,
    references: 1,
    failed: false,
    detach: () => {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    },
  };
  return surface;
}

/** Gives back a share. The last one destroys the context. */
export function releaseSurface(): void {
  if (!shared) return;
  shared.references -= 1;
  if (shared.references > 0) return;
  shared.detach();
  loseContext(shared.surface.gl);
  shared = null;
}

/**
 * Grows the shared canvas to at least `width` × `height` device pixels,
 * within the GPU's limit. It never shrinks, and resizing clears it: call it
 * before rendering, not after.
 */
export function fitSurface(surface: Surface, width: number, height: number): void {
  const { canvas, maxSide } = surface;
  if (canvas.width < width) canvas.width = Math.min(width, maxSide);
  if (canvas.height < height) canvas.height = Math.min(height, maxSide);
}

/**
 * Copies a rendered rectangle to a block's own canvas. The renderer draws at
 * the bottom left of the drawing buffer, where the WebGL origin is. When the
 * browser makes the drawing buffer smaller than the canvas, the canvas shows
 * it stretched, so the rectangle is mapped from buffer to canvas pixels.
 */
export function present(
  surface: Surface,
  rect: { width: number; height: number },
  destination: CanvasRenderingContext2D,
): void {
  const { canvas, gl } = surface;
  const bufferWidth = gl.drawingBufferWidth;
  const bufferHeight = gl.drawingBufferHeight;
  // A lost context reads 0 × 0 and drew nothing: the block keeps its last image.
  if (bufferWidth < 1 || bufferHeight < 1) return;
  const scaleX = canvas.width / bufferWidth;
  const scaleY = canvas.height / bufferHeight;
  destination.drawImage(
    canvas,
    0, (bufferHeight - rect.height) * scaleY, rect.width * scaleX, rect.height * scaleY,
    0, 0, rect.width, rect.height,
  );
}

/** Calls `listener` when the shared context is lost or restored. Returns the unsubscribe function. */
export function onSurfaceChange(listener: (event: SurfaceEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
