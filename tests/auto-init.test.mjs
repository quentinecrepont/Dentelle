import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import * as senja from "../dist/index.js";
import { installFakeBrowser } from "./fake-browser.mjs";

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
