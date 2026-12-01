import {
  INITIAL_ADAPTIVE_QUALITY,
  evaluateQualitySample,
  interruptQualitySampling,
} from "./adaptiveQuality.js";
import { cssFallback } from "./fallback.js";
import { QUALITY_LEVELS, fixedLevel } from "./quality.js";
import { RendererError, RibbonRenderer } from "./renderer.js";
import { renderSize } from "./renderSize.js";
import { clamp, DEFAULT_SETTINGS, resolvePreset, resolveSettings } from "./settings.js";
import { decodeSettings, isShortCode, S1_SETTINGS } from "./shortCode.js";
import {
  acquireSurface,
  fitSurface,
  onSurfaceChange,
  present,
  releaseSurface,
  type Surface,
} from "./sharedContext.js";
import type {
  RibbonInstance,
  RibbonMetrics,
  RibbonOptions,
  RibbonQuality,
  RibbonSettings,
  RibbonUpdateOptions,
} from "./types.js";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
/** A frame that comes after a stall must not jump the animation. */
const MAX_FRAME_SECONDS = 0.1;
/** Frame intervals are collected for this long before the quality is reassessed. */
const QUALITY_SAMPLE_MS = 1000;
/** A longer gap is a stall (tab switch, debugger), not a measure of speed. */
const MAX_SAMPLED_INTERVAL_MS = 250;
/** Rendering stops at about 60 frames per second, whatever the screen's refresh rate. */
const FRAME_INTERVAL_MS = 1000 / 60;
/** How early a frame may come and still be drawn, for timer jitter: about 14 ms after the last one. */
const FRAME_SLACK_MS = 2.7;
/**
 * Time past 1/60 s that a late frame passes on to the next one, at most: up to
 * a frame's worth, so a 75 Hz screen gets 60, and never two frames at once.
 */
const MAX_FRAME_CREDIT_MS = FRAME_INTERVAL_MS - FRAME_SLACK_MS;
/**
 * Screens faster than 100 Hz also pay an early frame back on the next one.
 * Without it, three frames of a 210 Hz screen (14.3 ms) pass the slack every
 * time: 70 frames per second. Slower screens keep every frame they can: a
 * debt there would skip one now and then, a visible stutter. The bar sits at
 * 100 Hz, not 75, so that one early frame of a 70 Hz screen never passes for
 * a fast screen; 75 to 100 Hz screens already get about 60 without the debt.
 */
const FAST_SCREEN_INTERVAL_MS = 1000 / 100;
const QUALITY_MODES: readonly string[] = ["auto", "high", "medium", "low"];

function validateQuality(value: unknown): RibbonQuality {
  if (typeof value !== "string" || !QUALITY_MODES.includes(value)) {
    throw new TypeError(
      `dentelle: "quality" must be "auto", "high", "medium" or "low" (${String(value)})`,
    );
  }
  return value as RibbonQuality;
}

const typeName = (value: unknown): string => (value === null ? "null" : typeof value);

/**
 * The ribbon that autoInit() started on an element, whose `data-dentelle-ready`
 * it set. Destroying that ribbon removes the attribute, so a later autoInit()
 * sets the element up again. An attribute that the page set stays.
 */
export const autoInitRibbons = new WeakMap<HTMLElement, RibbonInstance>();

/** A preset name, or a short code applied on the base of its format. */
function resolveBase(preset: unknown): Readonly<RibbonSettings> {
  if (typeof preset !== "string") {
    throw new TypeError(`dentelle: "preset" must be a preset name or a short code (got ${typeName(preset)})`);
  }
  return isShortCode(preset)
    ? resolveSettings(decodeSettings(preset), S1_SETTINGS)
    : resolvePreset(preset);
}

/** The block given as `target`: an element, or the page's body when the option is left out. */
function resolveTarget(target: unknown): HTMLElement {
  if (target === undefined) return document.body;
  if (typeof target === "object" && target !== null && (target as Node).nodeType === 1 && "style" in target) {
    return target as HTMLElement;
  }
  const got = typeof target === "string" ? `string "${target}"` : typeName(target);
  throw new TypeError(`dentelle: "target" must be an element (got ${got})`);
}

/** A ribbon on the whole page: one whose target is the page's <body> or <html>. */
const isPage = (target: HTMLElement): boolean =>
  target === document.body || target === document.documentElement;

/**
 * The layer of a ribbon on the whole page, whatever the page's CSS does to
 * the children of <body>: behind the content, out of the way of the pointer
 * and of screen readers, and the size its placement gives it.
 */
const LAYER_STYLE = {
  zIndex: "-1",
  pointerEvents: "none",
  margin: "0",
  padding: "0",
  border: "0",
  maxWidth: "none",
  maxHeight: "none",
};

/** True when this browser can render ribbons, false when they would use the CSS fallback. */
export function isWebGL2Supported(): boolean {
  if (typeof document === "undefined") return false;
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return false;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return true;
}

export function createRibbon(options: RibbonOptions = {}): RibbonInstance {
  // Everything invalid throws here, before the page is touched.
  let settings = resolveSettings(
    options,
    options.preset === undefined ? DEFAULT_SETTINGS : resolveBase(options.preset),
  );

  let qualityMode = validateQuality(options.quality ?? "auto");

  const target = resolveTarget(options.target);
  const respectReducedMotion = options.respectReducedMotion ?? true;
  const reducedMotion =
    respectReducedMotion && typeof matchMedia === "function"
      ? matchMedia(REDUCED_MOTION_QUERY)
      : null;

  // On the whole page, the ribbon draws in a layer of its own, the size of the
  // screen, first in <body>: the block it fills. Anywhere else, in the target.
  const body = isPage(target) ? document.body : null;
  const layer = body ? document.createElement("div") : null;
  const block = layer ?? target;
  const bodyIsolation = body?.style.isolation ?? "";

  const original = {
    isolation: target.style.isolation,
    position: target.style.position,
    backgroundColor: block.style.backgroundColor,
    backgroundImage: block.style.backgroundImage,
  };

  let surface: Surface | null = null;
  let renderer: RibbonRenderer | null = null;
  let blockCanvas: HTMLCanvasElement | null = null;
  let blockContext: CanvasRenderingContext2D | null = null;
  let unsubscribeSurface: (() => void) | null = null;

  let destroyed = false;
  let playing = true;
  let visible = true;
  let contextLost = false; // set from the surface once it is acquired
  /** The image on the canvas is out of date: settings, size or renderer changed. */
  let dirty = true;
  /** The CSS fallback shows until the first image: the context was lost before the ribbon could draw. */
  let standIn = false;
  /** The block's size, in CSS pixels, at the last ResizeObserver report. */
  let observedWidth = -1;
  let observedHeight = -1;

  // Without the observers the block counts as visible, and a block without a
  // size is measured again at every frame until it has one.
  let intersectionObserver: IntersectionObserver | null = null;
  let resizeObservers: ResizeObserver[] = [];

  let handle: number | null = null;
  let time = 0;
  /** When the last frame was drawn. */
  let lastTimestamp: number | null = null;
  /** When the last animation frame came, drawn or skipped. */
  let lastCallback: number | null = null;
  /** Time past 1/60 s that the last drawn frame passes on: see frame(). */
  let frameCredit = 0;
  let fps = 0;
  let fpsStart: number | null = null;
  let fpsFrames = 0;

  let adaptive = INITIAL_ADAPTIVE_QUALITY;
  let sampleStart: number | null = null;
  let sampleIntervals: number[] = [];
  /** The level in use: the fixed one, or the adaptive one in "auto". */
  const level = (): number => fixedLevel(qualityMode) ?? adaptive.level;

  /** Drops the partial sample. True when cutting a probe short changed the level. */
  function resetQualitySamples(): boolean {
    const before = adaptive.level;
    sampleStart = null;
    sampleIntervals = [];
    adaptive = interruptQualitySampling(adaptive);
    return adaptive.level !== before;
  }

  /** Adds one frame interval to the sample. True when evaluating it changed the level. */
  function sampleQuality(timestamp: number, interval: number): boolean {
    if (qualityMode !== "auto" || interval <= 0 || interval >= MAX_SAMPLED_INTERVAL_MS) {
      return false;
    }
    sampleStart ??= timestamp;
    sampleIntervals.push(interval);
    if (timestamp - sampleStart < QUALITY_SAMPLE_MS) return false;
    const before = adaptive.level;
    adaptive = evaluateQualitySample(adaptive, sampleIntervals, QUALITY_LEVELS.length - 1);
    sampleStart = timestamp;
    sampleIntervals = [];
    return adaptive.level !== before;
  }

  const rendersWithWebGL = (): boolean => surface !== null;

  function applyFallback(): void {
    const { backgroundColor, backgroundImage } = cssFallback(settings);
    block.style.backgroundColor = backgroundColor;
    block.style.backgroundImage = backgroundImage;
  }

  function restoreBackground(): void {
    block.style.backgroundColor = original.backgroundColor;
    block.style.backgroundImage = original.backgroundImage;
  }

  function restoreLayout(): void {
    // The page's layer keeps its place: the fallback shows in it, and destroy() removes it.
    if (layer) return;
    target.style.isolation = original.isolation;
    target.style.position = original.position;
  }

  /**
   * Places the page's layer for the attachment in use: at the top of the
   * page, one window high, so it scrolls away with the content; or fixed,
   * covering the screen.
   */
  function placeLayer(): void {
    if (!layer) return;
    const fixed = settings.attachment === "fixed";
    Object.assign(layer.style, {
      position: fixed ? "fixed" : "absolute",
      top: "0",
      right: fixed ? "0" : "",
      bottom: fixed ? "0" : "",
      left: "0",
      width: fixed ? "auto" : "100%",
      height: fixed ? "auto" : `${window.innerHeight}px`,
    });
  }

  /**
   * Keeps the scrolling layer one window high, as the window or a phone's
   * toolbar changes it. A fixed layer follows the screen through CSS. True
   * when the layer changed size.
   */
  function fitLayer(): boolean {
    if (!layer || settings.attachment !== "scroll") return false;
    // Pinch zoom may shrink innerHeight on iOS Safari: keep the last size.
    if ((window.visualViewport?.scale ?? 1) > 1) return false;
    const height = `${window.innerHeight}px`;
    if (layer.style.height === height) return false;
    layer.style.height = height;
    return true;
  }

  function dropSurface(): void {
    cancel();
    resetQualitySamples();
    unsubscribeSurface?.();
    unsubscribeSurface = null;
    releaseTargets();
    blockCanvas?.remove();
    blockCanvas = null;
    blockContext = null;
    if (surface) releaseSurface();
    surface = null;
  }

  /** Switches this ribbon to the static gradient for good. */
  function enterFallback(): void {
    dropSurface();
    restoreLayout();
    applyFallback();
    fps = 0;
  }

  function cancel(): void {
    if (handle !== null) cancelAnimationFrame(handle);
    handle = null;
  }

  function schedule(): void {
    if (handle === null) handle = requestAnimationFrame(frame);
  }

  const reduced = (): boolean => reducedMotion?.matches === true;
  /** Nothing moves: no motion, no iridescence drift, no grain. One frame shows it all. */
  const still = (): boolean => settings.speed === 0 && settings.iridescence === 0 && settings.grain === 0;
  const canRun = (): boolean =>
    !destroyed && rendersWithWebGL() && visible && !document.hidden && !contextLost;
  const animating = (): boolean => canRun() && playing && !reduced() && !still();
  /** A frame that could not draw is retried at the next one, unless a ResizeObserver will say when. */
  const retriesEachFrame = (): boolean => rendersWithWebGL() && resizeObservers.length === 0;

  /** Frees the render targets, the GPU memory of a ribbon nobody sees. The next draw builds them again. */
  function releaseTargets(): void {
    // After a loss the objects are already gone, so there is nothing to delete.
    if (!contextLost) renderer?.dispose();
    renderer = null;
  }

  /**
   * Draws the current state into the block's canvas. False when there is
   * nothing to draw yet: a block without a size, or a context lost whose
   * event has not come yet.
   */
  function draw(): boolean {
    if (!surface || !blockCanvas || !blockContext) return false;
    const quality = QUALITY_LEVELS[level()]!;
    // Computed once: the renderer and the copy use these sizes as they are.
    const size = renderSize(
      block.clientWidth,
      block.clientHeight,
      window.devicePixelRatio,
      quality.resolution,
      surface.maxSide,
      quality.maxOutputRatio,
    );
    if (!size) return false;

    if (!renderer) {
      // Building on a lost context fails, and would mean the CSS fallback for
      // good. Its "lost" then "restored" events come next: wait for them. A
      // surface lost while it built its programs has none until then.
      if (surface.gl.isContextLost() || !surface.programs) return false;
      try {
        renderer = new RibbonRenderer(surface.gl, surface.programs, surface.hdr);
      } catch (error) {
        if (!(error instanceof RendererError)) throw error;
        enterFallback();
        return true;
      }
    }

    const { output } = size;
    fitSurface(surface, output.width, output.height);
    renderer.render({ settings, time, size, quality });
    // Resizing clears a canvas, so only when the size really changed.
    if (blockCanvas.width !== output.width) blockCanvas.width = output.width;
    if (blockCanvas.height !== output.height) blockCanvas.height = output.height;
    present(surface, output, blockContext);
    // A context lost before its event copied nothing: the fallback stays until a real image.
    if (standIn && !surface.gl.isContextLost()) {
      standIn = false;
      restoreBackground();
    }
    dirty = false;
    return true;
  }

  /** Forgets the frame times: the next frame starts the clock again. */
  function restartClock(): void {
    lastTimestamp = null;
    lastCallback = null;
    frameCredit = 0;
  }

  function frame(timestamp: number): void {
    handle = null;
    if (!canRun()) return;
    if (!animating()) {
      // Still image: keep trying only until the block has a size.
      if (!draw() && retriesEachFrame()) schedule();
      return;
    }

    // At most about 60 frames per second: on a faster screen, frames that
    // come less than 1/60 s after the last one drawn are skipped. Time past
    // 1/60 s carries over, so a 75 or 90 Hz screen still gets about 60.
    const elapsed = lastTimestamp === null ? 0 : timestamp - lastTimestamp;
    // The screen's own interval: a frame that holds up the next one shows here.
    const tick = lastCallback === null ? 0 : timestamp - lastCallback;
    lastCallback = timestamp;
    if (lastTimestamp !== null) {
      if (elapsed + frameCredit < FRAME_INTERVAL_MS - FRAME_SLACK_MS) {
        schedule();
        return;
      }
      const fastScreen = tick > 0 && tick < FAST_SCREEN_INTERVAL_MS;
      frameCredit = clamp(
        elapsed + frameCredit - FRAME_INTERVAL_MS,
        fastScreen ? -FRAME_SLACK_MS : 0,
        MAX_FRAME_CREDIT_MS,
      );
    }

    time += Math.min(MAX_FRAME_SECONDS, elapsed / 1000);
    lastTimestamp = timestamp;
    const drawn = draw();
    if (drawn && rendersWithWebGL()) {
      // Only drawn frames are sampled, each with the screen interval that
      // ended on it: skipped frames are short by definition, and any interval
      // long enough to be slow ends on a drawn frame. The level applies from
      // the next frame.
      sampleQuality(timestamp, tick);
      fpsStart ??= timestamp;
      fpsFrames += 1;
      if (timestamp - fpsStart >= 1000) {
        fps = (fpsFrames * 1000) / (timestamp - fpsStart);
        fpsStart = timestamp;
        fpsFrames = 0;
      }
    }
    if (drawn || retriesEachFrame()) {
      if (rendersWithWebGL()) schedule();
    } else {
      // Waiting for the ResizeObserver: the wait is not a frame interval.
      restartClock();
    }
  }

  /** Brings the loop in line with the state: running, stopped, or one still frame owed. */
  function sync(): void {
    if (animating()) {
      schedule();
      return;
    }
    cancel();
    // Every stop ends the sample: a pause must not count as a slow frame.
    if (resetQualitySamples()) dirty = true;
    restartClock();
    fpsStart = null;
    fpsFrames = 0;
    fps = 0;
    if (rendersWithWebGL() && (!visible || document.hidden)) releaseTargets();
    if (canRun() && dirty && !draw() && retriesEachFrame()) schedule();
  }

  function invalidate(): void {
    dirty = true;
    sync();
  }

  // Surface and block canvas. The surface comes first: the shared canvas is created before ours.
  try {
    surface = acquireSurface();
  } catch (error) {
    if (!(error instanceof RendererError)) throw error;
  }
  // A surface without programs is still lost: the restore builds them.
  if (surface) contextLost = surface.gl.isContextLost();
  if (surface?.programs && !contextLost) {
    try {
      renderer = new RibbonRenderer(surface.gl, surface.programs, surface.hdr);
    } catch (error) {
      if (!(error instanceof RendererError)) {
        releaseSurface();
        throw error;
      }
      // The context went during the build, which then failed: like a ribbon
      // created during a loss, this one waits for "restored" and builds then.
      contextLost = surface.gl.isContextLost();
      if (!contextLost) {
        releaseSurface();
        surface = null;
      }
    }
  }
  if (surface) {
    blockCanvas = document.createElement("canvas");
    blockContext = blockCanvas.getContext("2d");
    if (!blockContext) {
      renderer?.dispose();
      renderer = null;
      releaseSurface();
      surface = null;
      blockCanvas = null;
    }
  }

  if (body && layer) {
    layer.setAttribute("aria-hidden", "true");
    Object.assign(layer.style, LAYER_STYLE);
    placeLayer();
    body.prepend(layer);
    // The layer's z-index of -1 then puts it above the page's background and
    // below its content, whatever <html> and <body> paint.
    body.style.isolation = "isolate";
  }

  if (surface && blockCanvas) {
    blockCanvas.setAttribute("aria-hidden", "true");
    Object.assign(blockCanvas.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: "-1",
    });
    block.prepend(blockCanvas);
    // The page's layer is positioned already, and its own z-index keeps the canvas's inside it.
    if (!layer) {
      target.style.isolation = "isolate";
      if (getComputedStyle(target).position === "static") target.style.position = "relative";
    }

    unsubscribeSurface = onSurfaceChange((event) => {
      if (destroyed) return;
      if (event === "failed") {
        enterFallback();
        return;
      }
      if (event === "lost") {
        contextLost = true;
        renderer = null;
        // Stops the loop and the frame clock: after the restore, the first
        // frame neither jumps the animation nor keeps the old frame rate.
        sync();
        return;
      }
      contextLost = false;
      invalidate();
    });
    // Until the context comes back, the block shows the CSS fallback rather than nothing.
    if (contextLost) {
      standIn = true;
      applyFallback();
    }
  } else {
    applyFallback();
  }

  // Visibility and size.
  const onVisibilityChange = (): void => sync();
  const onResize = (): void => {
    fitLayer();
    invalidate();
  };
  // A phone's toolbar may change the window's height with no resize event on
  // the window. A pinch zoom sends this one too, with nothing to redraw.
  const onViewportResize = (): void => {
    if (fitLayer()) invalidate();
  };
  const viewport = layer ? window.visualViewport ?? null : null;
  // Both boxes report a plain resize: only the first report of a new size
  // redraws, or a paused block would draw it twice.
  const onBoxResize = (): void => {
    const width = block.clientWidth;
    const height = block.clientHeight;
    if (width === observedWidth && height === observedHeight) return;
    observedWidth = width;
    observedHeight = height;
    invalidate();
  };
  const onMotionChange = (): void => invalidate();
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("resize", onResize);
  viewport?.addEventListener("resize", onViewportResize);
  reducedMotion?.addEventListener?.("change", onMotionChange);

  if (rendersWithWebGL()) {
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver((entries) => {
        const latest = entries[entries.length - 1];
        if (!latest) return;
        visible = latest.isIntersecting;
        sync();
      });
      intersectionObserver.observe(block);
    }
    if (typeof ResizeObserver !== "undefined") {
      // The canvas fills the padding box, which neither box follows alone: a
      // padding change moves only the border box of a content-box block, a
      // border width or a scrollbar only the content box of a border-box
      // block. An observer watches one box of an element, so one per box.
      resizeObservers = (["border-box", "content-box"] as const).map((box) => {
        const observer = new ResizeObserver(onBoxResize);
        observer.observe(block, { box });
        return observer;
      });
    }
  }

  sync();

  const instance: RibbonInstance = {
    target,

    update(updates: RibbonUpdateOptions): void {
      if (destroyed) return;
      if (updates.quality !== undefined) validateQuality(updates.quality);
      const base = updates.preset === undefined ? settings : resolveBase(updates.preset);
      const attachment = settings.attachment;
      settings = resolveSettings(updates, base);
      if (settings.attachment !== attachment) placeLayer();
      if (updates.quality !== undefined) {
        // Auto restarts its sampling from the level in use at this moment.
        // A probe in flight is cut short first, so its level does not stay.
        resetQualitySamples();
        const current = level();
        qualityMode = updates.quality;
        adaptive = { ...adaptive, level: current };
      }
      // The CSS fallback follows the settings, also while it stands in.
      if (standIn || !rendersWithWebGL()) applyFallback();
      if (rendersWithWebGL()) invalidate();
    },

    play(): void {
      if (destroyed) return;
      playing = true;
      sync();
    },

    pause(): void {
      if (destroyed) return;
      playing = false;
      sync();
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", onResize);
      viewport?.removeEventListener("resize", onViewportResize);
      reducedMotion?.removeEventListener?.("change", onMotionChange);
      intersectionObserver?.disconnect();
      for (const observer of resizeObservers) observer.disconnect();
      dropSurface();
      restoreLayout();
      restoreBackground();
      if (body && layer) {
        layer.remove();
        body.style.isolation = bodyIsolation;
      }
      if (autoInitRibbons.get(target) === instance) {
        autoInitRibbons.delete(target);
        delete target.dataset.dentelleReady;
      }
    },

    // Frozen: changing it would bypass the validation of update().
    getSettings: (): Readonly<RibbonSettings> => settings,

    getMetrics: (): RibbonMetrics => ({
      fps,
      qualityLevel: level(),
      renderer: rendersWithWebGL() ? "webgl2" : "css",
    }),
  };
  return instance;
}
