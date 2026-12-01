/**
 * The small part of the browser that Dentelle touches, so lifecycle tests can
 * run in Node. WebGL calls are recorded instead of executed, and animation
 * frames only run when a test advances the clock.
 *
 * Not provided by default: matchMedia (see setReducedMotion), document.fonts,
 * and the Resize, Intersection and Mutation observers, which Dentelle treats
 * as optional (see useResizeObserver and useIntersectionObserver). Nor is
 * window.visualViewport, which phones have and Dentelle leaves alone (see
 * useVisualViewport).
 */

/** Size limits of a typical desktop GPU. */
const DEFAULT_GL_LIMITS = Object.freeze({
  maxTextureSize: 16384,
  maxViewportDims: [16384, 16384],
  maxRenderbufferSize: 16384,
});

/** Switches and counters that the fake canvases read in getContext(). */
const shared = { webgl2Available: true, webglContexts: 0, glLimits: DEFAULT_GL_LIMITS };

/** Distinct values for the parameters that getParameter() answers. */
const GL_PARAMETERS = { MAX_TEXTURE_SIZE: 0x0d33, MAX_VIEWPORT_DIMS: 0x0d3a, MAX_RENDERBUFFER_SIZE: 0x84e8 };
/** Texture formats the renderer allocates, so tests can tell them apart. */
const GL_FORMATS = { RGBA: 0x1908, RGBA8: 0x8058, SRGB8_ALPHA8: 0x8c43, RGBA16F: 0x881a, UNSIGNED_BYTE: 0x1401, HALF_FLOAT: 0x140b };

class FakeEventTarget {
  #listeners = new Map();

  addEventListener(type, listener) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(listener);
  }

  removeEventListener(type, listener) {
    this.#listeners.get(type)?.delete(listener);
  }

  dispatch(type, properties = {}) {
    const event = { type, preventDefault() {}, ...properties };
    for (const listener of [...(this.#listeners.get(type) ?? [])]) {
      listener(event);
    }
  }

  listenerCount() {
    let count = 0;
    for (const listeners of this.#listeners.values()) count += listeners.size;
    return count;
  }
}

class HTMLElement extends FakeEventTarget {
  nodeType = 1;
  style = {
    position: "",
    isolation: "",
    zIndex: "",
    backgroundColor: "",
    backgroundImage: "",
  };
  dataset = {};
  /** The attributes set with setAttribute(), by name. */
  attributes = {};
  children = [];
  parentNode = null;
  clientWidth = 800;
  clientHeight = 600;

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  appendChild(child) {
    child.remove();
    this.children.push(child);
    child.parentNode = this;
    return child;
  }

  prepend(child) {
    child.remove();
    this.children.unshift(child);
    child.parentNode = this;
    return child;
  }

  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }
}

/**
 * A WebGL2 context that accepts every call. `lost` and `failSetup` let tests
 * simulate context loss and a restore that cannot rebuild its resources.
 * Like a browser, it clamps its drawing buffer to the GPU's size limits.
 */
function createFakeWebGl(canvas) {
  const limits = shared.glLimits;
  const maxSide = Math.min(limits.maxTextureSize, ...limits.maxViewportDims, limits.maxRenderbufferSize);
  const state = {
    lost: false,
    failSetup: false,
    draws: 0,
    instancedDraws: 0,
    lastInstanced: null,
    uploads: [],
    /** [width, height] of every texture allocation (texImage2D). */
    allocations: [],
    /** The { internalFormat, format, type } of every texImage2D call. */
    formats: [],
    /** Textures created and not deleted yet. */
    liveTextures: 0,
    /** Every viewport set, as [x, y, width, height]. */
    viewports: [],
    /** The last value set with uniform1f, by uniform name. */
    uniforms: {},
  };
  const methods = {
    ...GL_PARAMETERS,
    ...GL_FORMATS,
    getParameter: (name) => {
      if (name === GL_PARAMETERS.MAX_TEXTURE_SIZE) return limits.maxTextureSize;
      if (name === GL_PARAMETERS.MAX_VIEWPORT_DIMS) return Int32Array.from(limits.maxViewportDims);
      if (name === GL_PARAMETERS.MAX_RENDERBUFFER_SIZE) return limits.maxRenderbufferSize;
      return null;
    },
    createTexture: () => {
      if (state.failSetup || state.lost) return null;
      state.liveTextures += 1;
      return {};
    },
    deleteTexture: () => { state.liveTextures -= 1; },
    viewport: (...args) => { state.viewports.push(args); },
    isContextLost: () => state.lost,
    getExtension: (name) => {
      if (name === "WEBGL_lose_context") {
        return { loseContext: () => { state.lost = true; } };
      }
      if (name === "EXT_color_buffer_float") return {};
      return null;
    },
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (program, name) => ({ name }),
    uniform1f: (location, value) => {
      if (location) state.uniforms[location.name] = value;
    },
    drawArrays: () => { state.draws += 1; },
    drawArraysInstanced: (mode, first, count, instanceCount) => {
      state.instancedDraws += 1;
      state.lastInstanced = { mode, first, count, instanceCount };
    },
    texImage2D: (...args) => {
      state.uploads.push(args.at(-1));
      state.allocations.push([args[3], args[4]]);
      state.formats.push({ internalFormat: args[2], format: args[6], type: args[7] });
    },
  };

  return new Proxy(state, {
    get(target, property) {
      if (property in target) return target[property];
      // Like Chrome, a lost context reports a drawing buffer of 0 × 0.
      if (property === "drawingBufferWidth") return target.lost ? 0 : Math.min(canvas.width, maxSide);
      if (property === "drawingBufferHeight") return target.lost ? 0 : Math.min(canvas.height, maxSide);
      if (property in methods) return methods[property];
      if (typeof property !== "string") return undefined;
      if (/^[A-Z0-9_]+$/.test(property)) return 0;
      if (property.startsWith("create")) {
        return () => (target.failSetup || target.lost ? null : {});
      }
      return () => {};
    },
  });
}

class HTMLCanvasElement extends HTMLElement {
  width = 300;
  height = 150;
  gl = createFakeWebGl(this);
  /** The attributes of the last getContext("webgl2") call. */
  contextOptions = null;
  #context2d = null;

  getContext(type, options) {
    if (type === "webgl2") {
      shared.webglContexts += 1;
      this.contextOptions = options ?? null;
      return shared.webgl2Available ? this.gl : null;
    }
    if (type === "2d") {
      this.#context2d ??= {
        drawImage(...args) {
          this.copies++;
          this.lastCopy = args;
        },
        copies: 0,
        /** The arguments of the last drawImage() call. */
        lastCopy: null,
        clearRect() {},
      };
      return this.#context2d;
    }
    return null;
  }
}

/** Installs fresh browser globals and returns handles to drive them. */
export function installFakeBrowser() {
  shared.webgl2Available = true;
  shared.webglContexts = 0;
  shared.glLimits = DEFAULT_GL_LIMITS;

  const canvases = [];
  const document = new FakeEventTarget();
  Object.assign(document, {
    hidden: false,
    body: new HTMLElement(),
    documentElement: new HTMLElement(),
    /** Only "[data-dentelle]" is understood, on html, body and the children of body. */
    querySelectorAll(selector) {
      if (selector !== "[data-dentelle]") return [];
      return [document.documentElement, document.body, ...document.body.children].filter(
        (element) => element.dataset.dentelle !== undefined,
      );
    },
    createElement(tag) {
      if (tag !== "canvas") return new HTMLElement();
      const canvas = new HTMLCanvasElement();
      canvases.push(canvas);
      return canvas;
    },
  });

  const window = new FakeEventTarget();
  Object.assign(window, {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
  });

  let now = 0;
  let nextFrameId = 1;
  const frameCallbacks = new Map();

  Object.assign(globalThis, {
    window,
    document,
    HTMLElement,
    HTMLCanvasElement,
    getComputedStyle: (element) => ({
      position: element.style.position || "static",
    }),
    requestAnimationFrame(callback) {
      const id = nextFrameId++;
      frameCallbacks.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      frameCallbacks.delete(id);
    },
  });
  delete globalThis.matchMedia;
  delete globalThis.ResizeObserver;
  delete globalThis.IntersectionObserver;

  return {
    window,
    document,
    /** Every canvas created so far, in creation order. */
    canvases,
    createTarget: () => document.createElement("div"),
    pendingFrames: () => frameCallbacks.size,
    /** Number of getContext("webgl2") calls so far. */
    get webglContexts() {
      return shared.webglContexts;
    },
    /**
     * Size limits of the contexts created from now on: maxTextureSize,
     * maxViewportDims ([width, height]) and maxRenderbufferSize.
     */
    setGLLimits(limits) {
      shared.glLimits = { ...DEFAULT_GL_LIMITS, ...limits };
    },
    /**
     * Installs a ResizeObserver. `resize()` reports a new size to every
     * observer. `resizeBorderBox()` reports a change of the border box only,
     * as a padding change makes on a content-box element: like a browser, it
     * reaches only the observers watching { box: "border-box" }.
     * `resizeContentBox()` reports a change of the content box only, as a
     * border width change makes on a border-box element: it reaches only the
     * observers watching the default content box.
     */
    useResizeObserver() {
      /** Observer → its callback and the box it watches. */
      const observations = new Map();
      globalThis.ResizeObserver = class {
        #callback;
        constructor(callback) { this.#callback = callback; }
        observe(element, options) {
          observations.set(this, { callback: this.#callback, box: options?.box ?? "content-box" });
        }
        disconnect() { observations.delete(this); }
      };
      const notify = (watches) => {
        for (const { callback, box } of [...observations.values()]) if (watches(box)) callback([]);
      };
      return {
        resize: () => notify(() => true),
        resizeBorderBox: () => notify((box) => box === "border-box"),
        resizeContentBox: () => notify((box) => box === "content-box"),
      };
    },
    /**
     * Installs an IntersectionObserver. `show(visible)` moves every observed
     * block on or off screen. `observed()` lists the elements watched.
     */
    useIntersectionObserver() {
      /** Callback → the elements it watches. */
      const watching = new Map();
      globalThis.IntersectionObserver = class {
        #callback;
        constructor(callback) { this.#callback = callback; }
        observe(element) {
          if (!watching.has(this.#callback)) watching.set(this.#callback, []);
          watching.get(this.#callback).push(element);
        }
        disconnect() { watching.delete(this.#callback); }
      };
      return {
        show: (visible) => {
          for (const callback of [...watching.keys()]) callback([{ isIntersecting: visible }]);
        },
        observed: () => [...watching.values()].flat(),
      };
    },
    /**
     * Installs window.visualViewport, as phones have, and returns it.
     * `resize()` sends its resize event, as a toolbar or a pinch zoom does:
     * set window.innerHeight first for a toolbar.
     */
    useVisualViewport() {
      const viewport = new FakeEventTarget();
      viewport.resize = () => viewport.dispatch("resize");
      window.visualViewport = viewport;
      return viewport;
    },
    /** When false, getContext("webgl2") returns null. */
    setWebGL2Available(available) {
      shared.webgl2Available = available;
    },
    /** Installs (or removes) a matchMedia that reports reduced motion. */
    setReducedMotion(reduced) {
      if (!reduced) {
        delete globalThis.matchMedia;
        return;
      }
      globalThis.matchMedia = (query) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        addEventListener() {},
        removeEventListener() {},
      });
    },
    /**
     * Runs animation frames every `intervalMs` for `durationMs`. `intervalMs`
     * can be a function, called before each frame for the time it takes.
     */
    advance(durationMs, intervalMs = 1_000 / 60) {
      const end = now + durationMs;
      while (now < end) {
        now += typeof intervalMs === "function" ? intervalMs() : intervalMs;
        const callbacks = [...frameCallbacks.values()];
        frameCallbacks.clear();
        for (const callback of callbacks) callback(now);
      }
    },
    setHidden(hidden) {
      document.hidden = hidden;
      document.dispatch("visibilitychange");
    },
  };
}

/** The ribbon canvas that Dentelle inserted into `target`. */
export const ribbonCanvasOf = (target) =>
  target.children.find((child) => child instanceof HTMLCanvasElement);
