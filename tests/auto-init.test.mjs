import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import * as senja from "../dist/index.js";
import { installFakeBrowser, ribbonCanvasOf } from "./fake-browser.mjs";

const { encodeSettings, ribbonPresets } = senja;

let instances = [];
afterEach(() => {
  for (const ribbon of instances.splice(0)) ribbon.destroy();
});

function pageWith(...values) {
  const browser = installFakeBrowser();
  for (const value of values) {
    const element = browser.createTarget();
    element.dataset.senja = value;
    browser.document.body.appendChild(element);
  }
  return browser;
}

function run() {
  const created = senja.autoInit();
  instances.push(...created);
  return created;
}

test("creates one ribbon per data-senja element", () => {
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
  assert.ok(message.startsWith("senja:"));
  assert.ok(message.includes("sunset"));
  const [bad, good] = browser.document.querySelectorAll("[data-senja]");
  assert.equal(bad.dataset.senjaReady, undefined);
  assert.equal(good.dataset.senjaReady, "true");
});

test("does not initialise twice", () => {
  pageWith("blue-hour");
  assert.equal(run().length, 1);
  assert.equal(run().length, 0);
});

test("destroy lets a later autoInit set the element up again", () => {
  const browser = pageWith("blue-hour");
  const [element] = browser.document.querySelectorAll("[data-senja]");
  const [ribbon] = run();
  ribbon.destroy();
  assert.equal(element.dataset.senjaReady, undefined);
  const [again] = run();
  assert.ok(again, "a second ribbon on the kept element");
  assert.equal(element.dataset.senjaReady, "true");
  ribbon.destroy(); // the first ribbon again: the second one keeps its mark
  assert.equal(element.dataset.senjaReady, "true");
  assert.equal(run().length, 0);
});

test("destroy keeps a data-senja-ready that the page set", () => {
  const browser = pageWith("afterglow");
  const [element] = browser.document.querySelectorAll("[data-senja]");
  element.dataset.senjaReady = "true";
  assert.equal(run().length, 0);
  const ribbon = senja.createRibbon({ target: element });
  instances.push(ribbon);
  ribbon.destroy();
  assert.equal(element.dataset.senjaReady, "true");
  assert.equal(run().length, 0);
});

test("data-senja on body puts the ribbon on the whole page, in its own layer", () => {
  const browser = installFakeBrowser();
  const { body } = browser.document;
  // Blue Hour with attachment "fixed": the README's code.
  body.dataset.senja = "s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ";
  const content = browser.createTarget();
  body.appendChild(content);
  const [ribbon, ...others] = run();
  assert.equal(others.length, 0);
  assert.equal(ribbon.target, body);
  assert.equal(body.dataset.senjaReady, "true");
  const layer = body.children[0];
  assert.ok(ribbonCanvasOf(layer));
  assert.equal(layer.style.position, "fixed");
  assert.equal(ribbon.getSettings().attachment, "fixed");
  assert.equal(run().length, 0);
  ribbon.destroy();
  assert.deepEqual(body.children, [content]);
  assert.equal(body.dataset.senjaReady, undefined);
  assert.equal(body.style.isolation, "");
});

test("data-senja on body with a preset name scrolls with the page", () => {
  const browser = installFakeBrowser();
  browser.document.body.dataset.senja = "afterglow";
  const [ribbon] = run();
  assert.equal(ribbon.getSettings().attachment, "scroll");
  assert.equal(browser.document.body.children[0].style.position, "absolute");
});

test("destroying another ribbon on an element that autoInit set up keeps its mark", () => {
  const browser = pageWith("blue-hour");
  const [element] = browser.document.querySelectorAll("[data-senja]");
  run();
  const other = senja.createRibbon({ target: element });
  instances.push(other);
  other.destroy();
  assert.equal(element.dataset.senjaReady, "true");
  assert.equal(run().length, 0);
});
