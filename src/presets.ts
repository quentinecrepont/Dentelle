import { AFTERGLOW_STOPS } from "./afterglowStops.js";
import type { RibbonPresetName, RibbonSettings } from "./types.js";

const freeze = (settings: RibbonSettings): Readonly<RibbonSettings> =>
  Object.freeze({ ...settings, colorStops: Object.freeze([...settings.colorStops]) });

export const ribbonPresets: Readonly<Record<RibbonPresetName, Readonly<RibbonSettings>>> =
  Object.freeze({
    "blue-hour": freeze({
      threads: 56, lineWidth: 1.1, width: 0.2, amplitude: 0.2, noiseSize: 1.2,
      noiseDetail: 3, twist: 1.1, turbulence: 0.08, turbulenceSize: 1, curvature: 0,
      ribbonLength: 3, endFade: 0.24, speed: 0.2, motion: "evolve", noiseType: "perlin",
      tilt: 0, turn: 0, roll: 0, distance: 1, height: 0.62,
      aperture: 0.15, focus: 0, focusRange: 0, blades: 2, bladeRotation: 0,
      palette: "custom", background: "#121315", colorStops: ["#86a6dc", "#ffffff"],
      iridescence: 0, colorMix: 0, intensity: 1, glow: 0.7, response: "punchy",
      blur: "none", blurRadius: 14, bokehBoost: 0.6, grain: 0, grainSize: 1.3,
      attachment: "scroll",
    }),
    "nacreous-cloud": freeze({
      threads: 90, lineWidth: 1.3, width: 0.32, amplitude: 0.22, noiseSize: 1.5,
      noiseDetail: 3, twist: 0.7, turbulence: 0.15, turbulenceSize: 1.2, curvature: 0,
      ribbonLength: 3, endFade: 0.24, speed: 0.15, motion: "both", noiseType: "simplex",
      tilt: 35, turn: 0, roll: 0, distance: 1, height: 0.6,
      aperture: 0.45, focus: 0, focusRange: 0, blades: 2, bladeRotation: 0,
      palette: "custom", background: "#f6f6f4", colorStops: ["#8fb8ff", "#ff9fc6"],
      iridescence: 0.85, colorMix: 0, intensity: 1, glow: 0.9, response: "punchy",
      blur: "none", blurRadius: 10, bokehBoost: 0.4, grain: 0, grainSize: 1.3,
      attachment: "scroll",
    }),
    afterglow: freeze({
      threads: 120, lineWidth: 1, width: 0.1, amplitude: 0.05, noiseSize: 2.2,
      noiseDetail: 2, twist: 0.1, turbulence: 0.06, turbulenceSize: 1, curvature: 0.25,
      ribbonLength: 3, endFade: 0.24, speed: 0.08, motion: "slide", noiseType: "perlin",
      tilt: 0, turn: 0, roll: 0, distance: 1, height: 0.64,
      aperture: 0, focus: 0, focusRange: 0, blades: 2, bladeRotation: 0,
      palette: "custom", background: "#070a14", colorStops: AFTERGLOW_STOPS,
      iridescence: 0, colorMix: 0, intensity: 1.3, glow: 1.4, response: "punchy",
      blur: "none", blurRadius: 10, bokehBoost: 0.5, grain: 0, grainSize: 1.5,
      attachment: "scroll",
    }),
  });
