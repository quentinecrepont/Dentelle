import { hexToOklch, hexToRgb, srgbToLinear } from "./color.js";
import { focusDepth, focusZone } from "./projection.js";
import type { QualityLevel } from "./quality.js";
import type { RenderSize } from "./renderSize.js";
import { BOKEH, DOF, GAUSS } from "./shaders/lens.js";
import { COMPOSE, FULL_VERT, OUTPUT } from "./shaders/output.js";
import { LINE_FRAG, LINE_VERT } from "./shaders/ribbon.js";
import type { RibbonSettings } from "./types.js";

/** A shader that does not compile, a program that does not link, or GPU resources that cannot be created. */
export class RendererError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RendererError";
  }
}

/** A linked program, and its uniform locations looked up once. */
export interface Program {
  readonly program: WebGLProgram;
  uniform(name: string): WebGLUniformLocation | null;
}

/** Every program of the render, linked once per context and shared by all ribbons. */
export interface Programs {
  readonly lines: Program;
  readonly dof: Program;
  readonly gauss: Program;
  readonly compose: Program;
  readonly bokeh: Program;
  readonly output: Program;
}

export interface FrameInput {
  settings: RibbonSettings;
  /** Seconds of playback. */
  time: number;
  /** The output and internal sizes, computed by the caller (see renderSize). */
  size: RenderSize;
  quality: QualityLevel;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string, label: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new RendererError(`dentelle: could not create the ${label} shader`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "no log";
    gl.deleteShader(shader);
    throw new RendererError(`dentelle: the ${label} shader does not compile: ${log}`);
  }
  return shader;
}

function link(
  gl: WebGL2RenderingContext,
  vertex: WebGLShader,
  fragment: WebGLShader,
  label: string,
): Program {
  const program = gl.createProgram();
  if (!program) throw new RendererError(`dentelle: could not create the ${label} program`);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "no log";
    gl.deleteProgram(program);
    throw new RendererError(`dentelle: the ${label} program does not link: ${log}`);
  }
  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    uniform(name) {
      if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
      return locations.get(name) ?? null;
    },
  };
}

/** Compiles and links every program. Throws a RendererError that cites the GL log. */
export function createPrograms(gl: WebGL2RenderingContext): Programs {
  const shaders: WebGLShader[] = [];
  const shader = (type: number, source: string, label: string): WebGLShader => {
    const created = compile(gl, type, source, label);
    shaders.push(created);
    return created;
  };
  const linked: Program[] = [];
  const program = (vertex: WebGLShader, fragment: WebGLShader, label: string): Program => {
    const created = link(gl, vertex, fragment, label);
    linked.push(created);
    return created;
  };
  try {
    const lines = program(
      shader(gl.VERTEX_SHADER, LINE_VERT, "thread vertex"),
      shader(gl.FRAGMENT_SHADER, LINE_FRAG, "thread fragment"),
      "thread",
    );
    const fullScreen = shader(gl.VERTEX_SHADER, FULL_VERT, "full-screen vertex");
    const pass = (source: string, label: string): Program =>
      program(fullScreen, shader(gl.FRAGMENT_SHADER, source, label), label);
    return {
      lines,
      dof: pass(DOF, "depth of field"),
      gauss: pass(GAUSS, "Gaussian blur"),
      compose: pass(COMPOSE, "composition"),
      bokeh: pass(BOKEH, "bokeh"),
      output: pass(OUTPUT, "output"),
    };
  } catch (error) {
    for (const { program: created } of linked) gl.deleteProgram(created);
    throw error;
  } finally {
    // Linked programs keep what they need: the shader objects can go.
    for (const created of shaders) gl.deleteShader(created);
  }
}

/** A texture the render writes into, with its own framebuffer unless it is one of the layers. */
interface Target {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer | null;
  readonly mips: boolean;
  width: number;
  height: number;
}

const LAYER_SAMPLERS = ["uSharp", "uSoft", "uBlurred", "uVeryBlurred"] as const;
const MOTION_INDEX = { slide: 0, evolve: 1, both: 2 } as const;
const NOISE_INDEX = { perlin: 0, simplex: 1, value: 2, cellular: 3 } as const;
/** Display value where the film response starts to bend. */
const KNEE = { punchy: 0.9, soft: 0.65 } as const;
const MAX_STOPS = 6;

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * The rendering passes of one ribbon. It owns its render targets and draws the
 * finished image into the default framebuffer, at the bottom left.
 */
export class RibbonRenderer {
  readonly #gl: WebGL2RenderingContext;
  readonly #programs: Programs;
  readonly #hdr: boolean;
  readonly #vao: WebGLVertexArrayObject;
  /** Sharp, soft, blurred and very blurred light, written in one pass. */
  readonly #layers: readonly Target[];
  readonly #layersFramebuffer: WebGLFramebuffer;
  readonly #dof: Target;
  readonly #temp: Target;
  readonly #bloom: Target;
  readonly #scene: Target;
  readonly #blur: Target;
  readonly #stops = new Float32Array(MAX_STOPS * 3);
  #frame = 0;

  constructor(gl: WebGL2RenderingContext, programs: Programs, hdr: boolean) {
    this.#gl = gl;
    this.#programs = programs;
    this.#hdr = hdr;
    this.#vao = this.#create(gl.createVertexArray());
    this.#layersFramebuffer = this.#create(gl.createFramebuffer());
    this.#layers = [0, 1, 2, 3].map(() => this.#target(true, false));
    this.#dof = this.#target(true);
    this.#temp = this.#target(true);
    this.#bloom = this.#target(false);
    this.#scene = this.#target(true);
    this.#blur = this.#target(false);
  }

  /**
   * Draws one frame into the rectangle (0, 0, size.output.width,
   * size.output.height) of the default framebuffer.
   */
  render({ settings: s, time, size, quality }: FrameInput): void {
    const gl = this.#gl;
    // Output: the block's canvas. Internal: the render targets, at the quality
    // level's resolution. Lengths in CSS pixels are scaled to each.
    const { width: sw, height: sh, scale: screenDpr } = size.output;
    const { width: w, height: h, scale: dpr } = size.internal;
    // The post passes (depth of field, halo, whole-image blur) at half
    // resolution have the size of the first mip level.
    const post = quality.halfResPost ? 0.5 : 1;
    const pw = Math.max(1, Math.floor(w * post));
    const ph = Math.max(1, Math.floor(h * post));

    // Blur radii of the three blurred layers, in internal pixels.
    const maxCoc = Math.max(1, s.aperture * 0.15 * h);
    const levels = [0.12 * maxCoc, 0.4 * maxCoc, maxCoc] as const;
    const withDof = s.aperture > 0;
    const withHalo = s.glow > 0;

    gl.bindVertexArray(this.#vao);

    // 1. Threads, sharp, each sent to its blur layer.
    this.#allocateLayers(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#layersFramebuffer);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const lines = this.#programs.lines;
    const u = (name: string) => lines.uniform(name);
    gl.useProgram(lines.program);
    gl.uniform2f(u("uRes"), w, h);
    gl.uniform1f(u("uTime"), time);
    gl.uniform1f(u("uSpeed"), s.speed);
    gl.uniform1f(u("uAmp"), s.amplitude);
    gl.uniform1f(u("uNoiseSize"), s.noiseSize);
    gl.uniform1f(u("uWidth"), s.width);
    gl.uniform1f(u("uTwist"), s.twist);
    gl.uniform1f(u("uTurb"), s.turbulence);
    gl.uniform1f(u("uTurbSize"), s.turbulenceSize);
    gl.uniform1f(u("uCurve"), s.curvature);
    gl.uniform1f(u("uLength"), s.ribbonLength);
    gl.uniform1f(u("uEndFade"), s.endFade);
    gl.uniform1f(u("uHeight"), s.height);
    gl.uniform1f(u("uDistance"), s.distance);
    gl.uniform1f(u("uAperture"), s.aperture);
    gl.uniform1f(u("uIntensity"), s.intensity);
    gl.uniform1f(u("uIris"), s.iridescence);
    gl.uniform1f(u("uColorMix"), s.colorMix);
    gl.uniform1f(u("uLineWidth"), s.lineWidth * dpr);
    gl.uniform1f(u("uTilt"), radians(s.tilt));
    gl.uniform1f(u("uTurn"), radians(s.turn));
    gl.uniform1f(u("uRoll"), radians(s.roll));
    gl.uniform1f(u("uFocusDepth"), focusDepth(s, w / h));
    gl.uniform1f(u("uFocusZone"), focusZone(s, w / h));
    gl.uniform1f(u("uMaxCoc"), maxCoc);
    gl.uniform3f(u("uLevels"), levels[0], levels[1], levels[2]);
    gl.uniform1i(u("uMode"), MOTION_INDEX[s.motion]);
    gl.uniform1i(u("uNoise"), NOISE_INDEX[s.noiseType]);
    gl.uniform1i(u("uOctaves"), s.noiseDetail);
    gl.uniform1i(u("uThreads"), s.threads);
    gl.uniform1i(u("uSegments"), quality.segments);
    const stops = s.colorStops.slice(0, MAX_STOPS);
    stops.forEach((hex, i) => this.#stops.set(hexToOklch(hex), i * 3));
    gl.uniform3fv(u("uStops"), this.#stops);
    gl.uniform1i(u("uStopCount"), stops.length);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (quality.segments + 1), s.threads);
    gl.disable(gl.BLEND);
    // Only the layers that are read through their mip levels: all four by the
    // depth of field, the sharp one alone by the halo when there is no aperture.
    const sharp = this.#layers[0];
    for (const layer of withDof ? this.#layers : withHalo ? [sharp] : []) this.#mipmaps(layer);

    // 2. Depth of field: each layer through the lens, then added up. Without
    //    aperture, every thread is in the sharp layer, which is the light.
    let light = sharp;
    if (withDof) {
      const dof = this.#programs.dof;
      this.#allocate(this.#dof, pw, ph);
      gl.useProgram(dof.program);
      gl.uniform2f(dof.uniform("uRes"), pw, ph);
      gl.uniform3f(dof.uniform("uLevels"), levels[0] * post, levels[1] * post, levels[2] * post);
      gl.uniform1i(dof.uniform("uLensSamples"), quality.lensSamples);
      gl.uniform1f(dof.uniform("uSourceLod"), this.#sourceLod(sharp, ph));
      this.#lens(dof, s);
      LAYER_SAMPLERS.forEach((name, i) => this.#bind(dof, name, i, this.#layers[i]));
      this.#draw(this.#dof);
      if (withHalo) this.#mipmaps(this.#dof);
      light = this.#dof;
    }

    // 3. Halo.
    if (withHalo) {
      const sigma = (0.01 + 0.035 * Math.max(s.glow, 0.05)) * h * post;
      this.#gaussian(light, sigma, pw, ph, this.#bloom);
    }

    // 4. Background, light and halo.
    const compose = this.#programs.compose;
    const background = hexToRgb(s.background).map(srgbToLinear) as [number, number, number];
    const luminance = 0.2126 * background[0] + 0.7152 * background[1] + 0.0722 * background[2];
    this.#allocate(this.#scene, w, h);
    gl.useProgram(compose.program);
    gl.uniform2f(compose.uniform("uRes"), w, h);
    gl.uniform3fv(compose.uniform("uBg"), background);
    gl.uniform1f(compose.uniform("uGlow"), s.glow);
    gl.uniform1i(compose.uniform("uInk"), luminance > 0.4 ? 1 : 0);
    gl.uniform1i(compose.uniform("uSharpDetail"), light.height !== h ? 1 : 0);
    this.#bind(compose, "uLight", 0, light);
    // Without halo, the bloom is weighted by 0: any complete texture will do.
    this.#bind(compose, "uBloom", 1, withHalo ? this.#bloom : light);
    this.#bind(compose, "uSharp", 2, sharp);
    this.#draw(this.#scene);

    // 5. Blur of the whole image.
    let result = this.#scene;
    const radius = s.blurRadius * dpr;
    if (s.blur !== "none" && radius > 0.5) {
      this.#mipmaps(this.#scene);
      if (s.blur === "gaussian") {
        this.#gaussian(this.#scene, (radius / 2) * post, pw, ph, this.#blur);
      } else {
        const bokeh = this.#programs.bokeh;
        this.#allocate(this.#blur, pw, ph);
        gl.useProgram(bokeh.program);
        gl.uniform2f(bokeh.uniform("uRes"), pw, ph);
        gl.uniform1f(bokeh.uniform("uRadius"), radius * post);
        gl.uniform1f(bokeh.uniform("uBoost"), s.bokehBoost);
        gl.uniform1f(bokeh.uniform("uSourceLod"), this.#sourceLod(this.#scene, ph));
        this.#lens(bokeh, s);
        this.#bind(bokeh, "uTex", 0, this.#scene);
        this.#draw(this.#blur);
      }
      result = this.#blur;
    }

    // 6. Screen: film response, then grain at the screen's own resolution.
    const output = this.#programs.output;
    gl.useProgram(output.program);
    gl.uniform2f(output.uniform("uRes"), sw, sh);
    gl.uniform1f(output.uniform("uGrain"), s.grain);
    gl.uniform1f(output.uniform("uGrainSize"), s.grainSize * screenDpr);
    gl.uniform1f(output.uniform("uKnee"), KNEE[s.response]);
    gl.uniform3fv(output.uniform("uBg"), background);
    this.#frame = (this.#frame + 1) % 1_000_000;
    gl.uniform1ui(output.uniform("uFrame"), this.#frame);
    this.#bind(output, "uTex", 0, result);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, sw, sh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Frees the textures, framebuffers and vertex array. The programs belong to the caller. */
  dispose(): void {
    const gl = this.#gl;
    for (const target of [...this.#layers, this.#dof, this.#temp, this.#bloom, this.#scene, this.#blur]) {
      gl.deleteTexture(target.texture);
      if (target.framebuffer) gl.deleteFramebuffer(target.framebuffer);
    }
    gl.deleteFramebuffer(this.#layersFramebuffer);
    gl.deleteVertexArray(this.#vao);
  }

  #create<T>(resource: T | null): T {
    if (resource === null) throw new RendererError("dentelle: could not create the WebGL resources of the ribbon");
    return resource;
  }

  #target(mips: boolean, ownFramebuffer = true): Target {
    const gl = this.#gl;
    const texture = this.#create(gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const framebuffer = ownFramebuffer ? this.#create(gl.createFramebuffer()) : null;
    return { texture, framebuffer, mips, width: 0, height: 0 };
  }

  /**
   * Gives the texture a new size if it changed. Mipmapped textures get all
   * their levels at once, so they stay complete while only level 0 is drawn.
   */
  #allocate(target: Target, width: number, height: number): boolean {
    if (target.width === width && target.height === height) return false;
    const gl = this.#gl;
    target.width = width;
    target.height = height;
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    if (this.#hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    // SRGB8_ALPHA8 is color-renderable, filterable and mipmappable in WebGL2 core. It keeps
    // dark values at sRGB precision, while shaders still read and write linear light.
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (target.mips) gl.generateMipmap(gl.TEXTURE_2D);
    if (target.framebuffer) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    }
    return true;
  }

  #allocateLayers(width: number, height: number): void {
    let changed = false;
    for (const layer of this.#layers) changed = this.#allocate(layer, width, height) || changed;
    if (!changed) return;
    const gl = this.#gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#layersFramebuffer);
    const attachments = this.#layers.map((layer, i) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, layer.texture, 0);
      return gl.COLOR_ATTACHMENT0 + i;
    });
    gl.drawBuffers(attachments);
  }

  /** Mip level of `source` that matches one pixel of a pass `height` pixels high. */
  #sourceLod(source: Target, height: number): number {
    return Math.max(0, Math.round(Math.log2(source.height / height)));
  }

  #draw(target: Target): void {
    const gl = this.#gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #bind(program: Program, name: string, unit: number, target: Target): void {
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.uniform1i(program.uniform(name), unit);
  }

  #mipmaps(target: Target): void {
    const gl = this.#gl;
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  #lens(program: Program, s: RibbonSettings): void {
    const gl = this.#gl;
    // Two blades or fewer: a round aperture.
    gl.uniform1f(program.uniform("uBlades"), s.blades >= 3 ? s.blades : 0);
    gl.uniform1f(program.uniform("uBladeAngle"), radians(s.bladeRotation));
  }

  /** Two-pass Gaussian blur of `source` into `out`, through `temp`, at `width` × `height`. */
  #gaussian(source: Target, sigma: number, width: number, height: number, out: Target): void {
    const gl = this.#gl;
    const gauss = this.#programs.gauss;
    this.#allocate(this.#temp, width, height);
    this.#allocate(out, width, height);
    gl.useProgram(gauss.program);
    gl.uniform2f(gauss.uniform("uRes"), width, height);
    gl.uniform1f(gauss.uniform("uSigma"), sigma);
    gl.uniform1f(gauss.uniform("uSourceLod"), this.#sourceLod(source, height));
    gl.uniform2f(gauss.uniform("uDir"), 1, 0);
    this.#bind(gauss, "uTex", 0, source);
    this.#draw(this.#temp);
    // The second pass reads the first one prefiltered too: a thin horizontal
    // line, blurred sideways only, would otherwise be hit or missed by the
    // vertical samples and leave stripes in the halo.
    this.#mipmaps(this.#temp);
    gl.uniform1f(gauss.uniform("uSourceLod"), 0);
    gl.uniform2f(gauss.uniform("uDir"), 0, 1);
    this.#bind(gauss, "uTex", 0, this.#temp);
    this.#draw(out);
  }
}
