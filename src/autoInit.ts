import { autoInitRibbons, createRibbon } from "./createRibbon.js";
import type { RibbonInstance } from "./types.js";

/**
 * Starts one ribbon on every `[data-dentelle]` element that has none yet. The
 * attribute holds a preset name or a short code; empty means the default
 * preset. An invalid value is reported with `console.warn` and skipped, so a
 * typo never breaks the page. Destroying a ribbon started here lets a later
 * call set its element up again.
 */
export function autoInit(root: ParentNode = document): RibbonInstance[] {
  const instances: RibbonInstance[] = [];
  for (const element of Array.from(root.querySelectorAll<HTMLElement>("[data-dentelle]"))) {
    if (element.dataset.dentelleReady === "true") continue;
    const value = (element.dataset.dentelle ?? "").trim();
    try {
      const ribbon = createRibbon({ target: element, preset: value === "" ? undefined : value });
      instances.push(ribbon);
      element.dataset.dentelleReady = "true";
      autoInitRibbons.set(element, ribbon);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      console.warn(`dentelle: ignoring data-dentelle="${value}" (${error.message})`);
    }
  }
  return instances;
}
