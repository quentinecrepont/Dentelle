import { createRibbon } from "./createRibbon.js";
import type { RibbonInstance } from "./types.js";

/**
 * Starts one ribbon on every `[data-senja]` element that has none yet. The
 * attribute holds a preset name or a short code; empty means the default
 * preset. An invalid value is reported with `console.warn` and skipped, so a
 * typo never breaks the page.
 */
export function autoInit(root: ParentNode = document): RibbonInstance[] {
  const instances: RibbonInstance[] = [];
  for (const element of Array.from(root.querySelectorAll<HTMLElement>("[data-senja]"))) {
    if (element.dataset.senjaReady === "true") continue;
    const value = (element.dataset.senja ?? "").trim();
    try {
      instances.push(
        createRibbon({ target: element, preset: value === "" ? undefined : value }),
      );
      element.dataset.senjaReady = "true";
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      console.warn(`senja: ignoring data-senja="${value}" (${error.message})`);
    }
  }
  return instances;
}
