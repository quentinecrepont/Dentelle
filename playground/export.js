// Export texts, links and import for the playground. Pure: no DOM.
import {
  KEYS, STARTING_POINTS, startingSettings, toCode, fromCode,
  checkSettings, sameSettings, differingKeys, closestStartingPoint,
} from "./settings.js";

/** @typedef {import("./settings.js").RibbonSettings} RibbonSettings */
/** @typedef {import("./settings.js").StartingId} StartingId */

export const BLOCKS = Object.freeze(["header", "section", "footer", "page"]);

const DESCRIPTIONS = {
  header: "this site's header",
  section: "a section of this site",
  footer: "this site's footer",
  page: "this site's whole page",
};

/** The element a snippet puts the ribbon on: the whole page is <body>. @param {string} block */
const tagOf = (block) => (block === "page" ? "body" : block);

/** @param {string} origin @param {string} code @param {string} block */
export function buildLink(origin, code, block) {
  return `${origin}/dentelle#code=${code}&block=${block}`;
}

/** @param {string} hash @returns {{ code: string | null, block: string | null }} */
export function parseLinkHash(hash) {
  const params = new URLSearchParams(String(hash ?? "").replace(/^#/, ""));
  const block = params.get("block");
  return { code: params.get("code"), block: block !== null && BLOCKS.includes(block) ? block : null };
}

/** The largest settings file the playground opens: 100 KB. */
export const IMPORT_MAX_BYTES = 102400;

/** Never throws. @param {string} text @returns {RibbonSettings | null} */
export function parseImport(text) {
  try {
    if (typeof text !== "string") return null;
    const trimmed = text.trim();
    if (trimmed.includes("code=s1.")) {
      const match = /(?:^|[#?&])code=([^&#\s]*)/.exec(trimmed);
      if (!match) return null;
      return fromCode(decodeURIComponent(match[1]));
    }
    if (trimmed.startsWith("s1.")) return fromCode(trimmed);
    return parseJsonSetting(trimmed);
  } catch {
    return null;
  }
}

/**
 * Settings written as a JSON object, checked like createRibbon checks its
 * options, its `preset` included. Anything else is null: a short code, a
 * link, an array, or text that is not JSON. Never throws.
 * @param {string} text @returns {RibbonSettings | null}
 */
export function parseJsonSetting(text) {
  try {
    if (typeof text !== "string") return null;
    const trimmed = text.trim();
    if (!trimmed.startsWith("{")) return null;
    const given = JSON.parse(trimmed);
    const base = baseOf(given.preset);
    return base === null ? null : checkSettings(given, base);
  } catch {
    return null;
  }
}

/**
 * Whether a file is worth reading as settings: a .json name, in any letter
 * case, and between 1 byte and IMPORT_MAX_BYTES.
 * @param {{ name: string, size: number }} file
 */
export function readableJsonFile({ name, size }) {
  return typeof name === "string" && name.toLowerCase().endsWith(".json")
    && typeof size === "number" && size > 0 && size <= IMPORT_MAX_BYTES;
}

/**
 * The settings a JSON's `preset` starts from, as createRibbon resolves it:
 * Blue Hour when there is none, a starting point by its id, or a short code.
 * Null where createRibbon throws: an unknown name, a bad code, or not text.
 * @param {unknown} preset @returns {RibbonSettings | null}
 */
function baseOf(preset) {
  if (preset === undefined) return startingSettings("blue-hour");
  if (typeof preset !== "string") return null;
  if (preset.startsWith("s1.")) return fromCode(preset);
  return STARTING_POINTS.some(({ id }) => id === preset) ? startingSettings(preset) : null;
}

/** @param {RibbonSettings} settings @returns {string} */
export function presetValue(settings) {
  const found = STARTING_POINTS.find(({ id }) => sameSettings(settings, startingSettings(id)));
  return found ? found.id : toCode(settings);
}

/** @param {RibbonSettings} settings @param {string} block */
export function htmlSnippet(settings, block) {
  const tag = tagOf(block);
  return [
    '<script type="module" src="https://unpkg.com/dentelle@0.7"></script>',
    "",
    `<${tag} data-dentelle="${presetValue(settings)}" style="background-color: ${settings.background}">`,
    "  <!-- Your content -->",
    `</${tag}>`,
  ].join("\n");
}

const literal = (value) =>
  Array.isArray(value) ? `[${value.map((v) => JSON.stringify(v)).join(", ")}]`
    : typeof value === "number" ? String(value)
    : JSON.stringify(value);

/**
 * The preset, then the keys that differ from it. The whole page needs no
 * lookup: its target is document.body, always there for a module script.
 * @param {RibbonSettings} settings @param {string} block @param {StartingId} [prefer]
 */
export function npmSnippet(settings, block, prefer) {
  const preset = closestStartingPoint(settings, prefer);
  const page = block === "page";
  const indent = page ? "  " : "    ";
  const lines = [
    page ? `${indent}target: document.body,` : `${indent}target,`,
    `${indent}preset: ${JSON.stringify(preset)},`,
  ];
  for (const key of differingKeys(settings, startingSettings(preset))) {
    lines.push(`${indent}${key}: ${literal(settings[key])},`);
  }
  if (page) {
    return [
      "// npm install dentelle",
      'import { createRibbon } from "dentelle";',
      "",
      "createRibbon({",
      ...lines,
      "});",
    ].join("\n");
  }
  return [
    "// npm install dentelle",
    'import { createRibbon } from "dentelle";',
    "",
    `const target = document.querySelector(${JSON.stringify(block)});`,
    "if (target) {",
    "  createRibbon({",
    ...lines,
    "  });",
    "}",
  ].join("\n");
}

/** @param {RibbonSettings} settings */
export function jsonText(settings) {
  const ordered = {};
  for (const key of KEYS) ordered[key] = settings[key];
  return JSON.stringify(ordered, null, 2);
}

/** @param {string} name */
export function fileName(name) {
  const slug = String(name)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug ? `${slug}.json` : "dentelle-settings.json";
}

/** @param {{ settings: RibbonSettings, block: string, name: string, origin: string }} input */
export function claudeText({ settings, block, name, origin }) {
  const file = fileName(name);
  const link = buildLink(origin, toCode(settings), block);
  const page = block === "page";
  return [
    `Add a Dentelle ribbon of light behind ${DESCRIPTIONS[block]}.`,
    "",
    "1. Install it: npm install dentelle",
    `2. Save these settings as dentelle/${file}:`,
    jsonText(settings),
    "3. Once the element exists, create the ribbon:",
    '   import { createRibbon } from "dentelle";',
    `   import settings from "./dentelle/${file}";`,
    page
      ? "   createRibbon({ target: document.body, ...settings });"
      : "   createRibbon({ target: <the element>, ...settings });",
    "   In TypeScript, write ...(settings as RibbonOptions), with",
    '   import type { RibbonOptions } from "dentelle": JSON strings are typed',
    "   as plain strings.",
    page
      ? `4. Set <body>'s CSS background to ${settings.background}, so its text stays`
      : `4. Set the element's CSS background to ${settings.background}, so its text stays`,
    "   readable before the ribbon draws.",
    "5. In a single-page app, call destroy() on the ribbon when the element",
    "   leaves the page.",
    "",
    "Keep the settings in that JSON file. To tune them again, open",
    `${link}, export, and replace the file.`,
    "",
    `API: ${origin}/dentelle/llms.txt`,
  ].join("\n");
}
