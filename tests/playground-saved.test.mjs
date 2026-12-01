import test from "node:test";
import assert from "node:assert/strict";
import {
  STORAGE_KEY, FORMER_STORAGE_KEY, NAME_MAX, createSavedStore, newId, nextName, cleanName, nameFromFile,
} from "../playground/saved.js";
import { startingSettings, toCode } from "../playground/settings.js";

/** A Map-backed stand-in for localStorage. */
function fakeStorage(map = new Map()) {
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

const code90 = toCode({ ...startingSettings("blue-hour"), threads: 90 });
let count = 0;
const entry = (over = {}) => ({
  id: `id-${++count}`, name: "Blue Hour 2", from: "blue-hour", code: code90, free: ["#86a6dc", "#ffffff"], ...over,
});
const stored = (storage) => JSON.parse(storage.getItem(STORAGE_KEY));
const write = (storage, entries) => storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, entries }));

test("constants", () => {
  assert.equal(STORAGE_KEY, "dentelle.playground.saved");
  assert.equal(FORMER_STORAGE_KEY, "senja.playground.saved");
  assert.equal(NAME_MAX, 40);
});

test("a list saved before the rename still reads, and the first write moves it", () => {
  const x = entry();
  const y = entry({ name: "Dusk" });
  const storage = fakeStorage(new Map([[FORMER_STORAGE_KEY, JSON.stringify({ v: 1, entries: [x] })]]));
  const store = createSavedStore(storage);
  assert.deepEqual(store.entries(), [x]);
  assert.deepEqual(store.add(y), { ok: true });
  assert.deepEqual(stored(storage), { v: 1, entries: [x, y] });
  // Emptied under the current key, the list stays empty: the former one is not read again.
  store.remove(x.id);
  store.remove(y.id);
  assert.deepEqual(createSavedStore(storage).entries(), []);
});

test("an entry added is there for a new store on the same storage", () => {
  const storage = fakeStorage();
  const x = entry();
  const store = createSavedStore(storage);
  assert.equal(store.persistent(), true);
  assert.deepEqual(store.entries(), []);
  assert.deepEqual(store.add(x), { ok: true });
  assert.deepEqual(store.entries(), [x]);
  assert.deepEqual(stored(storage), { v: 1, entries: [x] });
  assert.deepEqual(createSavedStore(storage).entries(), [x]);
});

test("entries() is a copy", () => {
  const store = createSavedStore(fakeStorage());
  const x = entry();
  store.add(x);
  const list = store.entries();
  list[0].name = "changed";
  list[0].free[0] = "#000000";
  list.push(entry());
  assert.deepEqual(store.entries(), [x]);
  x.name = "changed after add";
  assert.equal(store.entries()[0].name, "Blue Hour 2");
});

test("unreadable entries are skipped, and an unknown starting point reads as Blue Hour", () => {
  const storage = fakeStorage();
  const good = entry({ name: "Good" });
  const dusk = entry({ name: "Dusk", from: "dusk" });
  write(storage, [
    entry({ code: "s1.!!" }),
    entry({ code: "s1." + Buffer.from('{"threads":"abc"}').toString("base64url") }),
    { ...entry(), name: undefined },
    good,
    entry({ free: ["#86a6dc"] }),
    null,
    "text",
    dusk,
  ]);
  assert.deepEqual(createSavedStore(storage).entries(), [good, { ...dusk, from: "blue-hour" }]);
});

test("an entry saved by 0.5 or 0.6 with attachment in its code still reads", () => {
  const storage = fakeStorage();
  // Saved with Fixed in 0.6: 0.6's README code for a fixed Blue Hour page.
  const fixed = entry({ name: "Fixed page", code: "s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ" });
  const scroll = entry({ name: "Scrolling", code: "s1." + Buffer.from('{"threads":90,"attachment":"scroll"}').toString("base64url") });
  write(storage, [fixed, scroll]);
  assert.deepEqual(createSavedStore(storage).entries(), [fixed, scroll]);
});

test("unreadable entries stay in storage when the list is written", () => {
  const storage = fakeStorage();
  const bad = entry({ code: "s1.!!" });
  write(storage, [bad]);
  const store = createSavedStore(storage);
  const x = entry();
  store.add(x);
  assert.deepEqual(stored(storage).entries, [bad, x]);
  assert.deepEqual(store.entries(), [x]);
});

test("corrupt JSON reads as an empty list, and add then works", () => {
  for (const text of ["{not json", "[]", '{"v":1}', '{"v":1,"entries":"x"}', "null"]) {
    const storage = fakeStorage(new Map([[STORAGE_KEY, text]]));
    const store = createSavedStore(storage);
    assert.deepEqual(store.entries(), [], text);
    assert.equal(store.persistent(), true, text);
    const x = entry();
    assert.deepEqual(store.add(x), { ok: true }, text);
    assert.deepEqual(store.entries(), [x], text);
    assert.deepEqual(stored(storage), { v: 1, entries: [x] }, text);
  }
});

test("blocked storage: the list lives in memory for the visit", () => {
  const blocked = {
    getItem() { throw new DOMException("The operation is insecure.", "SecurityError"); },
    setItem() { throw new DOMException("The operation is insecure.", "SecurityError"); },
    removeItem() {},
  };
  for (const storage of [blocked, null]) {
    const store = createSavedStore(storage);
    assert.equal(store.persistent(), false);
    const x = entry();
    const y = entry();
    assert.deepEqual(store.add(x), { ok: true });
    assert.deepEqual(store.add(y), { ok: true });
    assert.deepEqual(store.update(x.id, { name: "Hero" }), { ok: true });
    assert.deepEqual(store.remove(y.id), { ok: true });
    assert.deepEqual(store.entries(), [{ ...x, name: "Hero" }]);
    assert.deepEqual(store.reload(), [{ ...x, name: "Hero" }]);
  }
});

test("a storage that starts failing switches to memory, and the change still applies", () => {
  const storage = fakeStorage();
  const x = entry();
  const store = createSavedStore(storage);
  store.add(x);
  storage.setItem = () => { throw new Error("gone"); };
  const y = entry();
  assert.deepEqual(store.add(y), { ok: true });
  assert.equal(store.persistent(), false);
  assert.deepEqual(store.entries(), [x, y]);
  assert.deepEqual(stored(storage).entries, [x]);
});

test("full storage: add fails with \"full\" and changes nothing", () => {
  const storage = fakeStorage();
  const x = entry();
  const store = createSavedStore(storage);
  store.add(x);
  storage.setItem = () => { throw new DOMException("", "QuotaExceededError"); };
  assert.deepEqual(store.add(entry()), { ok: false, reason: "full" });
  assert.deepEqual(store.update(x.id, { name: "Hero" }), { ok: false, reason: "full" });
  assert.deepEqual(store.remove(x.id), { ok: false, reason: "full" });
  assert.deepEqual(store.entries(), [x]);
  assert.equal(store.persistent(), true);
  assert.deepEqual(stored(storage).entries, [x]);
});

test("two tabs: each write reads the stored list again", () => {
  const storage = fakeStorage();
  const a = createSavedStore(storage);
  const b = createSavedStore(storage);
  const x = entry({ name: "X" });
  const y = entry({ name: "Y" });
  a.add(x);
  b.add(y);
  assert.deepEqual(stored(storage).entries, [x, y]);
  assert.deepEqual(b.reload(), [x, y]);
  assert.deepEqual(a.entries(), [x], "a store only reads again on a write or a reload");
  assert.deepEqual(a.reload(), [x, y]);

  // A rename and a delete in one tab keep what the other added meanwhile.
  const z = entry({ name: "Z" });
  b.add(z);
  a.update(x.id, { name: "Hero" });
  assert.deepEqual(stored(storage).entries, [{ ...x, name: "Hero" }, y, z]);
  b.remove(y.id);
  a.remove(z.id);
  assert.deepEqual(stored(storage).entries, [{ ...x, name: "Hero" }]);
  assert.deepEqual(a.entries(), [{ ...x, name: "Hero" }]);
});

test("update changes only that entry, and remove removes only that one", () => {
  const store = createSavedStore(fakeStorage());
  const x = entry();
  const y = entry({ name: "Other" });
  store.add(x);
  store.add(y);
  assert.deepEqual(store.update(x.id, { name: "Hero" }), { ok: true });
  assert.deepEqual(store.entries(), [{ ...x, name: "Hero" }, y]);
  const code = toCode({ ...startingSettings("blue-hour"), twist: 2 });
  store.update(y.id, { code, free: ["#123456", "#abcdef"] });
  assert.deepEqual(store.entries(), [{ ...x, name: "Hero" }, { ...y, code, free: ["#123456", "#abcdef"] }]);
  assert.deepEqual(store.remove(y.id), { ok: true });
  assert.deepEqual(store.entries(), [{ ...x, name: "Hero" }]);
  assert.deepEqual(store.update("missing", { name: "Nobody" }), { ok: true });
  assert.deepEqual(store.remove("missing"), { ok: true });
  assert.deepEqual(store.entries(), [{ ...x, name: "Hero" }]);
});

test("nextName keeps the numbered name within NAME_MAX", () => {
  const long = "a".repeat(NAME_MAX);
  const two = `${"a".repeat(NAME_MAX - 2)} 2`;
  assert.equal(nextName(long, [long]), two);
  assert.equal(nextName(long, [two]), `${"a".repeat(NAME_MAX - 2)} 3`);
  assert.equal(nextName(long, []).length, NAME_MAX);
});

test("nextName", () => {
  assert.equal(nextName("Blue Hour", []), "Blue Hour 2");
  assert.equal(nextName("Blue Hour", ["Blue Hour 2"]), "Blue Hour 3");
  assert.equal(nextName("Blue Hour", ["Blue Hour 2", "Blue Hour 4"]), "Blue Hour 3");
  assert.equal(nextName("Shared setting", [], true), "Shared setting");
  assert.equal(nextName("Shared setting", ["Shared setting"], true), "Shared setting 2");
  assert.equal(nextName("Shared setting", ["Shared setting", "Shared setting 2"], true), "Shared setting 3");
});

test("cleanName", () => {
  assert.equal(cleanName("  Hero  ", "x"), "Hero");
  assert.equal(cleanName("   ", "x"), "x");
  assert.equal(cleanName("", "x"), "x");
  const long = "a".repeat(50);
  assert.equal(cleanName(long, "x"), "a".repeat(40));
  // The cut falls on a space: trimmed again.
  const spaced = "a".repeat(39) + "   " + "b".repeat(8);
  assert.equal(cleanName(spaced, "x"), "a".repeat(39));
  for (const input of [long, spaced, "  " + "c".repeat(60)]) assert.ok(cleanName(input, "x").length <= NAME_MAX);
  // Never half of an emoji.
  assert.equal(cleanName("a".repeat(39) + "\u{1F305}", "x"), "a".repeat(39));
});

test("nameFromFile: the file name without .json, cleaned like a typed name", () => {
  assert.equal(nameFromFile("hero-ribbon.json", "Shared setting"), "hero-ribbon");
  assert.equal(nameFromFile("Dusk.JSON", "x"), "Dusk");
  assert.equal(nameFromFile(".json", "Shared setting"), "Shared setting");
  assert.equal(nameFromFile("  .json", "Shared setting"), "Shared setting");
  // Only the final extension goes.
  assert.equal(nameFromFile("hero.json.json", "x"), "hero.json");
  assert.equal(nameFromFile("notes.txt", "x"), "notes.txt");
  const long = nameFromFile(`${"d".repeat(60)}.json`, "x");
  assert.ok(long.length <= NAME_MAX);
  assert.equal(long, "d".repeat(40));
});

test("newId: 1000 calls give 1000 distinct ids", () => {
  const ids = new Set(Array.from({ length: 1000 }, newId));
  assert.equal(ids.size, 1000);
  for (const id of ids) assert.match(id, /^[0-9a-f]{16,}$/);
});
