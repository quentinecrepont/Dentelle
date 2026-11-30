import { autoInit } from "./autoInit.js";
import { createRibbon, isWebGL2Supported } from "./createRibbon.js";
import { ribbonPresets } from "./presets.js";
import { QUALITY_LEVELS } from "./quality.js";
import { createPrograms, RibbonRenderer } from "./renderer.js";
import { renderSize } from "./renderSize.js";
import { decodeSettings, encodeSettings } from "./shortCode.js";

export const VERSION = "0.5.1";

export { autoInit, createRibbon, decodeSettings, encodeSettings, isWebGL2Supported, ribbonPresets };
export type {
  RibbonAttachment,
  RibbonBlur,
  RibbonInstance,
  RibbonMetrics,
  RibbonMotion,
  RibbonNoiseType,
  RibbonOptions,
  RibbonPalette,
  RibbonPresetName,
  RibbonQuality,
  RibbonResponse,
  RibbonSettings,
  RibbonUpdateOptions,
} from "./types.js";

/**
 * Internal, not part of the public API: lets the tests reach the rendering
 * engine. Undocumented, and it may change in any release.
 */
export const __internals = { createPrograms, RibbonRenderer, QUALITY_LEVELS, ribbonPresets, renderSize };
