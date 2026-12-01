import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import * as dentelle from "../dist/index.js";
import { installFakeBrowser, ribbonCanvasOf } from "./fake-browser.mjs";

const { encodeSettings, ribbonPresets } = dentelle;

let instances = [];
afterEach(() => {
  for (const ribbon of instances.splice(0)) ribbon.destroy();
});

function pageWith(...values) {
  const browser = installFakeBrowser();
  for (const value of values) {
    const element = browser.createTarget();
    element.dataset.dentelle = value;
    browser.document.body.appendChild(element);
  }
  return browser;
}

function run() {
  const created = dentelle.autoInit();
  instances.push(...created);
  return created;
}

test("creates one ribbon per data-dentelle element", () => {
  pageWith("blue-hour", "afterglow");
  const created = run();
  assert.equal(created.length, 2);
  assert.equal(created[1].getSettings().curvature, 0.25);
});

test("accepts short codes", () => {
  pageWith(encodeSettings({ ...ribbonPresets.afterglow, twist: 2 }));
  const [ribbon] = run();
  assert.equal(ribbon.getSettings().twist, 2);
});

test("uses the default preset for an empty attribute", (t) => {
  pageWith("");
  const warn = t.mock.method(console, "warn", () => {});
  const [ribbon] = run();
  assert.equal(warn.mock.callCount(), 0);
  assert.deepEqual(ribbon.getSettings(), ribbonPresets["blue-hour"]);
});

test("warns and skips unknown values", (t) => {
  const browser = pageWith("sunset", "afterglow");
  const warn = t.mock.method(console, "warn", () => {});
  const created = run();
  assert.equal(created.length, 1);
  assert.equal(warn.mock.callCount(), 1);
  const message = warn.mock.calls[0].arguments[0];
  assert.ok(message.startsWith("dentelle:"));
  assert.ok(message.includes("sunset"));
  const [bad, good] = browser.document.querySelectorAll("[data-dentelle]");
  assert.equal(bad.dataset.dentelleReady, undefined);
  assert.equal(good.dataset.dentelleReady, "true");
});

test("does not initialise twice", () => {
  pageWith("blue-hour");
  assert.equal(run().length, 1);
  assert.equal(run().length, 0);
});

test("destroy lets a later autoInit set the element up again", () => {
  const browser = pageWith("blue-hour");
  const [element] = browser.document.querySelectorAll("[data-dentelle]");
  const [ribbon] = run();
  ribbon.destroy();
  assert.equal(element.dataset.dentelleReady, undefined);
  const [again] = run();
  assert.ok(again, "a second ribbon on the kept element");
  assert.equal(element.dataset.dentelleReady, "true");
  ribbon.destroy(); // the first ribbon again: the second one keeps its mark
  assert.equal(element.dataset.dentelleReady, "true");
  assert.equal(run().length, 0);
});

test("destroy keeps a data-dentelle-ready that the page set", () => {
  const browser = pageWith("afterglow");
  const [element] = browser.document.querySelectorAll("[data-dentelle]");
  element.dataset.dentelleReady = "true";
  assert.equal(run().length, 0);
  const ribbon = dentelle.createRibbon({ target: element });
  instances.push(ribbon);
  ribbon.destroy();
  assert.equal(element.dataset.dentelleReady, "true");
  assert.equal(run().length, 0);
});

test("data-dentelle on body puts the ribbon on the whole page, in its own fixed layer", () => {
  const browser = installFakeBrowser();
  const { body } = browser.document;
  // The README's example.
  body.dataset.dentelle = "afterglow";
  const content = browser.createTarget();
  body.appendChild(content);
  const [ribbon, ...others] = run();
  assert.equal(others.length, 0);
  assert.equal(ribbon.target, body);
  assert.equal(body.dataset.dentelleReady, "true");
  const layer = body.children[0];
  assert.ok(ribbonCanvasOf(layer));
  assert.equal(layer.style.position, "fixed");
  assert.deepEqual(ribbon.getSettings(), ribbonPresets.afterglow);
  assert.equal(run().length, 0);
  ribbon.destroy();
  assert.deepEqual(body.children, [content]);
  assert.equal(body.dataset.dentelleReady, undefined);
  assert.equal(body.style.isolation, "");
});

test("data-dentelle on body with a 0.5 or 0.6 code that holds attachment: the same ribbon, fixed", () => {
  const b64url = (text) => Buffer.from(text).toString("base64url");
  // 0.6's README code for a fixed Blue Hour page, and the same with "scroll".
  for (const code of ["s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ", "s1." + b64url('{"attachment":"scroll"}')]) {
    const browser = installFakeBrowser();
    browser.document.body.dataset.dentelle = code;
    const [ribbon] = run();
    assert.ok(ribbon, code);
    assert.deepEqual(ribbon.getSettings(), ribbonPresets["blue-hour"]);
    assert.equal(browser.document.body.children[0].style.position, "fixed");
    ribbon.destroy();
  }
});

test("destroying another ribbon on an element that autoInit set up keeps its mark", () => {
  const browser = pageWith("blue-hour");
  const [element] = browser.document.querySelectorAll("[data-dentelle]");
  run();
  const other = dentelle.createRibbon({ target: element });
  instances.push(other);
  other.destroy();
  assert.equal(element.dataset.dentelleReady, "true");
  assert.equal(run().length, 0);
});
