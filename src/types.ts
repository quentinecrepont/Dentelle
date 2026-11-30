export type RibbonPresetName = "blue-hour" | "nacreous-cloud" | "afterglow";
export type RibbonMotion = "slide" | "evolve" | "both";
export type RibbonNoiseType = "perlin" | "simplex" | "value" | "cellular";
export type RibbonPalette = "custom";
export type RibbonBlur = "none" | "gaussian" | "bokeh";
export type RibbonResponse = "soft" | "punchy";
export type RibbonQuality = "auto" | "high" | "medium" | "low";
export type RibbonAttachment = "scroll" | "fixed";

export interface RibbonSettings {
  threads: number;
  lineWidth: number;
  width: number;
  amplitude: number;
  noiseSize: number;
  noiseDetail: number;
  twist: number;
  turbulence: number;
  turbulenceSize: number;
  curvature: number;
  ribbonLength: number;
  endFade: number;
  speed: number;
  motion: RibbonMotion;
  noiseType: RibbonNoiseType;
  tilt: number;
  turn: number;
  roll: number;
  distance: number;
  height: number;
  aperture: number;
  focus: number;
  focusRange: number;
  blades: number;
  bladeRotation: number;
  palette: RibbonPalette;
  background: string;
  colorStops: readonly string[];
  iridescence: number;
  colorMix: number;
  intensity: number;
  glow: number;
  response: RibbonResponse;
  blur: RibbonBlur;
  blurRadius: number;
  bokehBoost: number;
  grain: number;
  grainSize: number;
  /**
   * For a ribbon on the whole page: "scroll" fills the first screen and
   * scrolls away with the content, "fixed" stays on the screen behind it.
   * No effect on a block.
   */
  attachment: RibbonAttachment;
}

/** Keys of RibbonSettings whose values are numbers. */
export type NumericKey = {
  [Key in keyof RibbonSettings]: RibbonSettings[Key] extends number ? Key : never;
}[keyof RibbonSettings];

/**
 * A preset name or a short code. `string & {}` keeps the names in the type,
 * so editors offer them; a plain `| string` would absorb them.
 */
type RibbonPresetOption = RibbonPresetName | (string & {});

export interface RibbonOptions extends Partial<RibbonSettings> {
  target?: HTMLElement;
  preset?: RibbonPresetOption;
  quality?: RibbonQuality;
  respectReducedMotion?: boolean;
}

export interface RibbonUpdateOptions extends Partial<RibbonSettings> {
  preset?: RibbonPresetOption;
  quality?: RibbonQuality;
}

export interface RibbonMetrics {
  fps: number;
  qualityLevel: number;
  renderer: "webgl2" | "css";
}

export interface RibbonInstance {
  readonly target: HTMLElement;
  update(options: RibbonUpdateOptions): void;
  play(): void;
  pause(): void;
  destroy(): void;
  /** The settings in use, frozen. */
  getSettings(): Readonly<RibbonSettings>;
  getMetrics(): RibbonMetrics;
}
