import { hexToRgb } from "./color.js";
import type { RibbonSettings } from "./types.js";

const round = (value: number): number => Math.round(value * 100) / 100;
const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

/**
 * A static stand-in for the ribbon, for browsers without WebGL2: a vertical
 * gradient that is transparent outside a band centered on the ribbon's height.
 */
export function cssFallback(settings: RibbonSettings): {
  backgroundColor: string;
  backgroundImage: string;
} {
  const center = settings.height * 100;
  const half = Math.max(4, settings.width * 50 + settings.amplitude * 25);
  const start = clampPercent(center - half);
  const end = clampPercent(center + half);
  const last = settings.colorStops.length - 1;

  const stops = settings.colorStops.map((hex, index) => {
    const [r, g, b] = hexToRgb(hex).map((channel) => Math.round(channel * 255));
    const position = round(start + ((end - start) * index) / last);
    return `rgb(${r} ${g} ${b} / 0.85) ${position}%`;
  });

  return {
    backgroundColor: settings.background,
    backgroundImage: `linear-gradient(to bottom, transparent 0%, transparent ${round(start)}%, ${stops.join(", ")}, transparent ${round(end)}%, transparent 100%)`,
  };
}
