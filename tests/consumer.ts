// Compiled, never run: it checks what a TypeScript user of the package sees.
// `tsc -p tsconfig.test.json` resolves "dentelle" to dist/index.d.ts.
import {
  autoInit,
  createRibbon,
  decodeSettings,
  encodeSettings,
  isWebGL2Supported,
  ribbonPresets,
  type RibbonBlur,
  type RibbonInstance,
  type RibbonMetrics,
  type RibbonMotion,
  type RibbonNoiseType,
  type RibbonOptions,
  type RibbonPresetName,
  type RibbonQuality,
  type RibbonResponse,
  type RibbonSettings,
  type RibbonUpdateOptions,
} from "dentelle";

const preset: RibbonPresetName = "afterglow";
const quality: RibbonQuality = "auto";
const motion: RibbonMotion = "both";
const noiseType: RibbonNoiseType = "cellular";
const blur: RibbonBlur = "bokeh";
const response: RibbonResponse = "soft";

const options: RibbonOptions = {
  target: document.body,
  preset,
  quality,
  motion,
  noiseType,
  blur,
  response,
  threads: 80,
  ribbonLength: 1.2,
  endFade: 0.5,
  focusRange: 0.3,
  colorStops: ["#86a6dc", "#ffffff"],
  colorMix: 0.5,
  respectReducedMotion: true,
};

const ribbon: RibbonInstance = createRibbon(options);
ribbon.update({ speed: 0.3, preset: "blue-hour" });
ribbon.pause();
ribbon.play();
const metrics: RibbonMetrics = ribbon.getMetrics();
const renderer: "webgl2" | "css" = metrics.renderer;
const settings: RibbonSettings = ribbon.getSettings();
const code: string = encodeSettings(settings);
const decoded: Partial<RibbonSettings> = decodeSettings(code);
const blueHour: RibbonSettings = ribbonPresets["blue-hour"];
const supported: boolean = isWebGL2Supported();
const instances: RibbonInstance[] = autoInit();
ribbon.destroy();

/** True when A and B are the same type. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
// The preset names stay in the type, so editors offer them, instead of collapsing to string.
const createKeepsPresetNames: Equals<Exclude<RibbonOptions["preset"], undefined>, string> = false;
const updateKeepsPresetNames: Equals<Exclude<RibbonUpdateOptions["preset"], undefined>, string> = false;

// @ts-expect-error preset is a name or a short code, not a number
createRibbon({ preset: 42 });
// @ts-expect-error "radial" is not a blur
createRibbon({ blur: "radial" });
// attachment is gone since 0.7: the page's ribbon is always fixed. The
// library ignores it at run time, but the types no longer offer it.
// @ts-expect-error attachment is no longer an option
createRibbon({ attachment: "fixed" });
// @ts-expect-error nor an update
ribbon.update({ attachment: "scroll" });
// @ts-expect-error nor a setting
const attachment: unknown = settings.attachment;
// @ts-expect-error nor an exported type
type Attachment = import("dentelle").RibbonAttachment;
const settingsHaveNoAttachment: "attachment" extends keyof RibbonSettings ? false : true = true;

export type { Attachment };
export {
  attachment, blueHour, createKeepsPresetNames, decoded, instances, renderer, settingsHaveNoAttachment, supported,
  updateKeepsPresetNames,
};
