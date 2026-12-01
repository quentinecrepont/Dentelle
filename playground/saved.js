// The playground's saved settings, kept in localStorage. Pure: no DOM. The
// storage comes in as a parameter, so the tests give it a fake one.
import { STARTING_POINTS, fromCode, hexOrNull } from "./settings.js";

/** @typedef {import("./settings.js").StartingId} StartingId */
/** @typedef {{ id: string, name: string, from: StartingId, code: string, free: [string, string] }} Entry */
/** @typedef {{ ok: true } | { ok: false, reason: "full" }} Result */
/**
 * @typedef {{
 *   entries: () => Entry[],
 *   add: (entry: Entry) => Result,
 *   update: (id: string, patch: Partial<Entry>) => Result,
 *   remove: (id: string) => Result,
 *   reload: () => Entry[],
 *   persistent: () => boolean,
 * }} SavedStore
 */

export const STORAGE_KEY = "dentelle.playground.saved";
/** Where the list was kept before the library was renamed from Senja. Read until the first write. */
export const FORMER_STORAGE_KEY = "senja.playground.saved";
export const NAME_MAX = 40;

const STARTING_IDS = STARTING_POINTS.map((point) => point.id);

/** A stored entry as the page can use it, or null when it can't be read. @returns {Entry | null} */
function readEntry(item) {
  if (typeof item !== "object" || item === null) return null;
  const { id, name, from, code, free } = item;
  if (typeof id !== "string" || id === "") return null;
  if (typeof name !== "string" || name.trim() === "") return null;
  if (typeof code !== "string" || fromCode(code) === null) return null;
  if (!Array.isArray(free) || free.length !== 2) return null;
  const pair = free.map(hexOrNull);
  if (pair.includes(null)) return null;
  // A starting point a later library no longer has falls back to Blue Hour.
  return { id, name, from: STARTING_IDS.includes(from) ? from : "blue-hour", code, free: [pair[0], pair[1]] };
}

/** The entries that can be read, in order. A repeated id keeps its first entry. @returns {Entry[]} */
function readable(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const entry = readEntry(item);
    if (entry && !seen.has(entry.id)) {
      seen.add(entry.id);
      out.push(entry);
    }
  }
  return out;
}

/** @param {Entry} entry @returns {Entry} */
const copy = (entry) => ({ id: entry.id, name: entry.name, from: entry.from, code: entry.code, free: [entry.free[0], entry.free[1]] });

const isQuotaError = (error) => error?.name === "QuotaExceededError" || error?.name === "NS_ERROR_DOM_QUOTA_REACHED";

/**
 * The saved list. Every write reads the stored list again, changes one thing
 * and writes it back, so two open tabs don't erase each other's entries.
 * A full storage refuses the write and changes nothing. Any other storage
 * error, or no storage at all, switches the store to memory for the rest of
 * the visit, and the change still applies there.
 * @param {Storage | null} storage @returns {SavedStore}
 */
export function createSavedStore(storage) {
  let persistent = storage != null;
  /** @type {Entry[]} */
  let list = [];

  /**
   * The stored list as written, unreadable entries included. Throws when the
   * storage does. A list saved under the former key reads until the first
   * write moves it to the current one.
   */
  function readStored() {
    const text = storage.getItem(STORAGE_KEY) ?? storage.getItem(FORMER_STORAGE_KEY);
    if (text === null) return [];
    try {
      const data = JSON.parse(text);
      return Array.isArray(data?.entries) ? data.entries : [];
    } catch {
      return []; // corrupt JSON reads as an empty list
    }
  }

  function reload() {
    if (persistent) {
      try {
        list = readable(readStored());
      } catch {
        persistent = false;
      }
    }
    return list.map(copy);
  }

  /**
   * Applies one change to the stored list, or to the memory list once storage
   * is out. Stored entries this page can't read are written back as they were.
   * @param {(items: any[]) => any[]} change @returns {Result}
   */
  function write(change) {
    if (persistent) {
      try {
        const next = change(readStored());
        try {
          storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, entries: next }));
        } catch (error) {
          if (isQuotaError(error)) return { ok: false, reason: "full" };
          throw error;
        }
        list = readable(next);
        return { ok: true };
      } catch {
        persistent = false;
      }
    }
    list = readable(change(list));
    return { ok: true };
  }

  reload();
  return {
    entries: () => list.map(copy),
    add: (entry) => write((items) => [...items, copy(entry)]),
    update: (id, patch) => write((items) => items.map((item) => (item?.id === id ? { ...item, ...patch, id } : item))),
    remove: (id) => write((items) => items.filter((item) => item?.id !== id)),
    reload,
    persistent: () => persistent,
  };
}

/** A random id. crypto.randomUUID needs a secure context; getRandomValues does not. */
export function newId() {
  const bytes = new Uint8Array(12);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The base followed by the lowest free number from 2: "Blue Hour 2", then
 * "Blue Hour 3". With allowBare, the base alone comes first while it is free.
 * @param {string} base @param {string[]} taken @param {boolean} [allowBare]
 */
export function nextName(base, taken, allowBare = false) {
  const names = new Set(taken);
  if (allowBare && !names.has(base)) return base;
  // The base is cut so the number fits in NAME_MAX, never ending on half an emoji.
  const numbered = (n) => {
    const suffix = ` ${n}`;
    let cut = base.slice(0, Math.max(0, NAME_MAX - suffix.length));
    if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}${suffix}`;
  };
  let n = 2;
  while (names.has(numbered(n))) n++;
  return numbered(n);
}

/**
 * A typed name, trimmed and cut to NAME_MAX characters. An empty name keeps
 * the previous one.
 * @param {string} input @param {string} previous
 */
export function cleanName(input, previous) {
  const trimmed = input.trim();
  if (trimmed === "") return previous;
  let cut = trimmed.slice(0, NAME_MAX);
  // Never end on half of a character outside the basic plane, like an emoji.
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return cut.trim();
}

/**
 * A setting file's name without its final .json, cleaned like a typed name.
 * An empty result keeps `fallback`.
 * @param {string} fileName @param {string} fallback
 */
export function nameFromFile(fileName, fallback) {
  return cleanName(String(fileName).replace(/\.json$/i, ""), fallback);
}
