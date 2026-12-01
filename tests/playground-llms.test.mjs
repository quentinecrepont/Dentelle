import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { KEYS, STARTING_POINTS, startingSettings } from "../playground/settings.js";

const text = await readFile(new URL("../playground/llms.txt", import.meta.url), "utf8");
const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("llms.txt opens with the name and the package's version", () => {
  assert.ok(text.startsWith("# Dentelle"));
  assert.ok(text.includes(`Dentelle ${version} is`));
});

test("llms.txt names every setting key and starting point", () => {
  for (const key of KEYS) {
    assert.ok(text.includes(`\`${key}\``), `missing key ${key}`);
  }
  for (const { id } of STARTING_POINTS) {
    assert.ok(text.includes(id), `missing starting point ${id}`);
  }
});

test("llms.txt covers the API surface and the links", () => {
  for (const word of [
    "data-dentelle", "s1.", "createRibbon", "update", "pause", "play", "destroy",
    "respectReducedMotion",
    "https://github.com/quentinecrepont/Dentelle",
    "https://quentinecrepont.com/dentelle",
  ]) {
    assert.ok(text.includes(word), `missing ${word}`);
  }
});

test("llms.txt's HTML examples give each preset its own background", () => {
  const examples = [...text.matchAll(/data-dentelle="([a-z-]+)" style="background-color: (#[\da-f]+)"/g)];
  assert.ok(examples.length > 0, "no HTML example with a preset and a background");
  for (const [, id, color] of examples) {
    assert.equal(color, startingSettings(id).background, `background of the ${id} example`);
  }
});

test("llms.txt has no em or en dash", () => {
  assert.ok(!/[–—]/.test(text));
});
