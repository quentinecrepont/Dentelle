import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { installFakeBrowser, ribbonCanvasOf } from "./fake-browser.mjs";

test("the build has no shared chunk: auto-module.js imports index.js and nothing else", () => {
  const dist = new URL("../dist/", import.meta.url);
  const imports = (file) => [...readFileSync(new URL(file, dist), "utf8").matchAll(/\bfrom\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(readdirSync(dist).filter((file) => file.endsWith(".js")).sort(), ["auto-module.js", "auto.js", "index.js"]);
  assert.deepEqual(imports("index.js"), []);
  assert.deepEqual(imports("auto.js"), []);
  assert.deepEqual(imports("auto-module.js"), ["./index.js"]);
});

test("dist/auto.js works alone, without the files next to it", async (t) => {
  // As served by a CDN under another path, or copied to a site on its own.
  const directory = mkdtempSync(join(tmpdir(), "dentelle-auto-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const copy = join(directory, "auto.js");
  copyFileSync(new URL("../dist/auto.js", import.meta.url), copy);

  const browser = installFakeBrowser();
  const block = browser.createTarget();
  block.dataset.dentelle = "";
  browser.document.body.appendChild(block);
  await import(pathToFileURL(copy).href);
  assert.equal(block.dataset.dentelleReady, "true");
  assert.ok(ribbonCanvasOf(block));
});
