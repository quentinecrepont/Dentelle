import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, openPlayground, closeAll } from "./browser.mjs";
import { startingSettings, toCode } from "../../playground/settings.js";
import { jsonText } from "../../playground/export.js";

let browser;
before(async () => {
  browser = await launch();
});
after(closeAll);

const blueHour = startingSettings("blue-hour");
const NOT_SETTING = "This file isn't a Dentelle setting.";
const DROP_TEXT = "Drop a JSON file to open it";

/**
 * Opens the playground in a fresh context (a clean localStorage), closed
 * when the test ends. The ribbon starts paused (reduced motion), which
 * leaves SwiftShader's time to the page.
 */
async function open(t, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  return openPlayground(browser, { context });
}

/** Sets a slider the way a drag does: a new value, then an input event. */
async function setValue(page, label, value) {
  await page.getByLabel(label, { exact: true }).evaluate((input, next) => {
    input.value = String(next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

const text = (page, selector) => page.locator(selector).textContent();
const slider = (page, label) => page.getByLabel(label, { exact: true }).inputValue();
const pressed = (locator) => locator.getAttribute("aria-pressed");
const preset = (page, id) => page.locator(`[data-preset="${id}"]`);
const field = (page) => page.locator("#saved input.rename");
const indicator = (page) => page.getByText(DROP_TEXT, { exact: true });

/** The rows under the Saved label, in order, as drawn: their text and whether they are selected. */
const savedList = (page) => page.evaluate(() =>
  [...document.querySelectorAll("#shared .item, #saved .item")]
    .filter((item) => item.getClientRects().length > 0)
    .map((item) => ({ text: item.innerText.trim(), pressed: item.getAttribute("aria-pressed") })));

/** Waits until an element's text is exactly `expected`. */
const waitForText = (page, selector, expected) =>
  page.waitForFunction(([s, e]) => document.querySelector(s)?.textContent === e, [selector, expected], { timeout: 5000 });

/** A file as setInputFiles takes it. */
const file = (name, content) => ({ name, mimeType: name.endsWith(".json") ? "application/json" : "text/plain", buffer: Buffer.from(content) });

/** Opens a file through the Import button and the browser's file chooser. */
async function importByButton(page, payload) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator("#import-file").click()]);
  await chooser.setFiles(payload);
}

/** Puts a file in the page's file input, with no click: the focus stays where it was. */
const importByInput = (page, payload) => page.locator('input[type="file"]').setInputFiles(payload);

/**
 * Starts a drag over the page with one DataTransfer for the whole drag, as a
 * drag from the desktop has: files ({ name, content }) and an optional text.
 */
const startDrag = (page, { files = [], text: plain } = {}) => page.evaluate(([list, plainText]) => {
  const data = new DataTransfer();
  for (const f of list) data.items.add(new File([f.content], f.name, { type: f.name.endsWith(".json") ? "application/json" : "" }));
  if (plainText !== undefined) data.setData("text/plain", plainText);
  window.testDrag = data;
}, [files, plain]);

/**
 * Fires one drag event at an element, with the drag's DataTransfer. Returns
 * whether the page cancelled it (preventDefault), as a drop target does.
 */
const fire = (page, type, selector = "body", relatedSelector = null) => page.evaluate(([t, s, r]) => {
  const event = new DragEvent(t, {
    bubbles: true, cancelable: true, dataTransfer: window.testDrag,
    relatedTarget: r === null ? null : document.querySelector(r),
  });
  return !document.querySelector(s).dispatchEvent(event);
}, [type, selector, relatedSelector]);

test("the Saved row has Import before Save, and Import opens a .json file chooser", async (t) => {
  const { page, errors } = await open(t);
  const button = page.locator("#import-file");
  assert.equal(await page.locator("#import-file + #save").count(), 1);
  assert.equal(await button.getAttribute("class"), "reset");
  assert.equal(await button.textContent(), "Import");
  assert.equal(await page.locator('input[type="file"]').isVisible(), false);
  assert.equal(await indicator(page).isVisible(), false);

  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button.click()]);
  assert.equal(chooser.isMultiple(), false);
  assert.equal(await chooser.element().getAttribute("accept"), ".json,application/json");
  assert.deepEqual(errors, []);
});

test("Import opens a JSON file as the temporary entry, named after the file", async (t) => {
  const { page, errors } = await open(t);
  await importByButton(page, file("hero-ribbon.json", '{"threads": 33}'));
  await waitForText(page, "#count", "33 threads");
  assert.deepEqual(await savedList(page), [{ text: "hero-ribbon\nNot saved yet", pressed: "true" }]);
  assert.equal(await pressed(preset(page, "blue-hour")), "false");
  assert.equal(await slider(page, "Number of threads"), "33");
  assert.equal(await page.locator("#reset").getAttribute("title"), 'Restores "hero-ribbon" as it was opened');

  // The setting that was selected did not change.
  await preset(page, "blue-hour").click();
  assert.equal(await slider(page, "Number of threads"), "56");
  assert.equal(await text(page, "#count"), "56 threads");

  // The export uses its name.
  await page.locator("#shared .item").click();
  await page.locator("#export").click();
  await page.waitForFunction(() => document.getElementById("export-dialog").open);
  assert.equal(await text(page, "#export-title"), 'Export "hero-ribbon"');
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);

  // A second file replaces it: one temporary entry at a time.
  await importByButton(page, file("Dusk.JSON", '{"preset": "afterglow", "threads": 44}'));
  await waitForText(page, "#count", "44 threads");
  assert.deepEqual(await savedList(page), [{ text: "Dusk\nNot saved yet", pressed: "true" }]);
  assert.equal(await page.getByLabel("Background", { exact: true }).inputValue(), startingSettings("afterglow").background);
  assert.deepEqual(errors, []);
});

test("a settings file from 0.5 or 0.6 with attachment opens, without it", async (t) => {
  const { page, errors } = await open(t);
  const afterglow = startingSettings("afterglow");
  // 0.6 wrote the key last. Any value opens, even one 0.6 refused.
  for (const [name, attachment, threads] of [["fixed-page.json", "fixed", 44], ["odd.json", "sticky", 45]]) {
    await importByButton(page, file(name, JSON.stringify({ ...afterglow, threads, attachment }, null, 2)));
    await waitForText(page, "#count", `${threads} threads`);
    assert.notEqual(await text(page, "#saved-note"), NOT_SETTING, name);
    assert.deepEqual(await savedList(page), [{ text: `${name.slice(0, -5)}\nNot saved yet`, pressed: "true" }]);
    assert.equal(await page.getByLabel("Background", { exact: true }).inputValue(), afterglow.background);
  }
  // Exported again, it holds no trace of the old key.
  await page.locator("#export").click();
  await page.waitForFunction(() => document.getElementById("export-dialog").open);
  assert.equal(await text(page, "#export-code"), toCode({ ...afterglow, threads: 45 }));
  await page.locator("#export-dialog .segmented").getByRole("button", { name: "JSON", exact: true }).click();
  assert.equal(await page.locator("#export-json").inputValue(), jsonText({ ...afterglow, threads: 45 }));
  assert.deepEqual(errors, []);
});

test("Save keeps an imported setting under its file's name, numbered when taken", async (t) => {
  const { page, errors } = await open(t);
  await importByButton(page, file("hero-ribbon.json", '{"threads": 33}'));
  await waitForText(page, "#count", "33 threads");
  assert.equal(await page.locator("#save").getAttribute("title"), "Save as a new setting");
  await page.locator("#save").click();
  await field(page).waitFor();
  assert.equal(await field(page).inputValue(), "hero-ribbon");
  assert.equal(await field(page).evaluate((input) => input === document.activeElement), true);
  await page.keyboard.press("Enter");
  assert.deepEqual(await savedList(page), [{ text: "hero-ribbon", pressed: "true" }]);
  assert.equal(await slider(page, "Number of threads"), "33");

  await importByButton(page, file("hero-ribbon.json", '{"threads": 34}'));
  await waitForText(page, "#count", "34 threads");
  await page.locator("#save").click();
  await field(page).waitFor();
  assert.equal(await field(page).inputValue(), "hero-ribbon 2");
  await page.keyboard.press("Enter");
  assert.deepEqual(await savedList(page), [{ text: "hero-ribbon", pressed: "false" }, { text: "hero-ribbon 2", pressed: "true" }]);
  assert.deepEqual(errors, []);
});

test("a file that isn't a Dentelle setting is refused, and nothing else changes", async (t) => {
  const { page, errors } = await open(t);
  // A temporary entry already there stays as it is.
  await importByButton(page, file("hero-ribbon.json", '{"threads": 33}'));
  await waitForText(page, "#count", "33 threads");
  await preset(page, "blue-hour").click();
  await setValue(page, "Number of threads", 90);

  const refused = [
    file("notes.txt", '{"threads": 12}'),
    file("bad.json", "{bad"),
    file("code.json", toCode({ ...blueHour, threads: 12 })),
    file("link.json", `http://x/dentelle#code=${toCode({ ...blueHour, threads: 12 })}&block=footer`),
    file("list.json", "[]"),
    file("empty.json", ""),
    { name: "binary.json", mimeType: "application/json", buffer: Buffer.from([0x00, 0xff, 0xfe, 0x7b, 0x01, 0x80]) },
    file("wrong.json", '{"motion": "zzz"}'),
    // Valid settings, one byte over 100 KB.
    file("big.json", '{"threads": 12}'.padEnd(102401, " ")),
  ];
  for (const payload of refused) {
    await importByButton(page, payload);
    await waitForText(page, "#saved-note", NOT_SETTING);
    assert.equal(await pressed(preset(page, "blue-hour")), "true", payload.name);
    assert.equal(await slider(page, "Number of threads"), "90", payload.name);
    assert.equal(await text(page, "#count"), "90 threads", payload.name);
    assert.deepEqual(await savedList(page), [{ text: "hero-ribbon\nNot saved yet", pressed: "false" }], payload.name);
    // The notice goes with the next action.
    await preset(page, "blue-hour").click();
    assert.notEqual(await text(page, "#saved-note"), NOT_SETTING);
  }

  // Exactly 100 KB still opens.
  await importByButton(page, file("edge.json", '{"threads": 12}'.padEnd(102400, " ")));
  await waitForText(page, "#count", "12 threads");
  assert.deepEqual(errors, []);
});

test("a JSON file dragged over the page shows the indicator, and dropping it opens it", async (t) => {
  const { page, errors } = await open(t);
  await startDrag(page, { files: [{ name: "hero-ribbon.json", content: '{"threads": 33}' }] });
  assert.equal(await fire(page, "dragenter", ".panel"), true);
  assert.equal(await fire(page, "dragover", ".panel"), true);
  assert.equal(await indicator(page).isVisible(), true);
  // No animation under reduced motion.
  assert.equal(await page.locator("#drop").evaluate((el) => getComputedStyle(el).animationName), "none");
  // Moving from one element to another inside the page keeps it.
  assert.equal(await fire(page, "dragenter", "#page"), true);
  await fire(page, "dragleave", ".panel", "#page");
  assert.equal(await fire(page, "dragover", "#page"), true);
  assert.equal(await indicator(page).isVisible(), true);

  // The page takes the drop, so the browser does not open the file itself.
  assert.equal(await fire(page, "drop", "#page"), true);
  assert.equal(await indicator(page).isVisible(), false);
  await waitForText(page, "#count", "33 threads");
  assert.deepEqual(await savedList(page), [{ text: "hero-ribbon\nNot saved yet", pressed: "true" }]);
  assert.equal(await pressed(preset(page, "blue-hour")), "false");

  // With several files, the first one opens.
  await startDrag(page, { files: [{ name: "first.json", content: '{"threads": 44}' }, { name: "second.json", content: '{"threads": 55}' }] });
  await fire(page, "dragenter");
  await fire(page, "dragover");
  await fire(page, "drop");
  await waitForText(page, "#count", "44 threads");
  assert.deepEqual(await savedList(page), [{ text: "first\nNot saved yet", pressed: "true" }]);

  // A dropped file that isn't a setting is refused like an imported one.
  await startDrag(page, { files: [{ name: "notes.txt", content: '{"threads": 12}' }] });
  await fire(page, "dragenter");
  assert.equal(await indicator(page).isVisible(), true);
  await fire(page, "drop");
  await waitForText(page, "#saved-note", NOT_SETTING);
  assert.equal(await indicator(page).isVisible(), false);
  assert.equal(await text(page, "#count"), "44 threads");
  assert.deepEqual(errors, []);
});

test("a drag that leaves the window hides the indicator and opens nothing", async (t) => {
  const { page, errors } = await open(t);
  await startDrag(page, { files: [{ name: "hero-ribbon.json", content: '{"threads": 33}' }] });
  await fire(page, "dragenter", ".stage");
  await fire(page, "dragover", ".stage");
  assert.equal(await indicator(page).isVisible(), true);
  // Out of the window: the last element left, toward nothing.
  await fire(page, "dragleave", ".stage");
  assert.equal(await indicator(page).isVisible(), false);
  assert.deepEqual(await savedList(page), []);
  assert.equal(await pressed(preset(page, "blue-hour")), "true");

  // A new drag shows it again.
  await fire(page, "dragenter", ".stage");
  assert.equal(await indicator(page).isVisible(), true);
  await fire(page, "dragleave", ".stage");
  assert.equal(await indicator(page).isVisible(), false);
  assert.deepEqual(errors, []);
});

test("a drag that carries only text shows no indicator and opens nothing", async (t) => {
  const { page, errors } = await open(t);
  await startDrag(page, { text: '{"threads": 33}' });
  assert.equal(await fire(page, "dragenter", ".panel"), false);
  assert.equal(await fire(page, "dragover", ".panel"), false);
  assert.equal(await indicator(page).isVisible(), false);
  assert.equal(await fire(page, "drop", ".panel"), false);
  assert.deepEqual(await savedList(page), []);
  assert.equal(await pressed(preset(page, "blue-hour")), "true");
  assert.notEqual(await text(page, "#saved-note"), NOT_SETTING);
  assert.equal(await text(page, "#count"), "56 threads");
  assert.deepEqual(errors, []);
});

test("an import during a rename keeps the typed name first", async (t) => {
  const { page, errors } = await open(t);
  await page.locator("#save").click();
  await field(page).waitFor();
  await page.keyboard.type("Dawn");
  await importByInput(page, file("hero-ribbon.json", '{"threads": 33}'));
  await waitForText(page, "#count", "33 threads");
  assert.equal(await field(page).count(), 0);
  assert.deepEqual(await savedList(page), [
    { text: "hero-ribbon\nNot saved yet", pressed: "true" },
    { text: "Dawn", pressed: "false" },
  ]);

  // The same with a drop, and the renamed entry keeps its own settings.
  await page.locator("#saved .item").click();
  await page.locator("#saved .item .name").click();
  await field(page).waitFor();
  await page.keyboard.type("Dusk");
  await startDrag(page, { files: [{ name: "second.json", content: '{"threads": 44}' }] });
  await fire(page, "dragenter");
  await fire(page, "dragover");
  await fire(page, "drop");
  await waitForText(page, "#count", "44 threads");
  assert.equal(await field(page).count(), 0);
  assert.deepEqual(await savedList(page), [
    { text: "second\nNot saved yet", pressed: "true" },
    { text: "Dusk", pressed: "false" },
  ]);
  await page.locator("#saved .item").click();
  assert.equal(await slider(page, "Number of threads"), "56");
  assert.deepEqual(errors, []);
});

test("with the Export dialog open, a dropped file opens and the dialog shows it", async (t) => {
  const { page, errors } = await open(t);
  await page.locator("#export").click();
  await page.waitForFunction(() => document.getElementById("export-dialog").open);
  await startDrag(page, { files: [{ name: "hero-ribbon.json", content: '{"threads": 33}' }] });
  await fire(page, "dragenter", "#export-dialog");
  assert.equal(await fire(page, "dragover", "#export-dialog"), true);
  // Over the dialog, in the top layer.
  assert.equal(await indicator(page).isVisible(), true);
  assert.equal(await page.locator("#drop").evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await fire(page, "drop", "#export-dialog"), true);
  await waitForText(page, "#export-title", 'Export "hero-ribbon"');
  assert.equal(await page.locator("#export-dialog").evaluate((dialog) => dialog.open), true);
  assert.equal(await indicator(page).isVisible(), false);
  await page.locator("#export-dialog").getByRole("button", { name: "JSON", exact: true }).click();
  assert.equal(await page.locator("#export-json").inputValue(), jsonText({ ...blueHour, threads: 33 }));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.deepEqual(await savedList(page), [{ text: "hero-ribbon\nNot saved yet", pressed: "true" }]);
  assert.deepEqual(errors, []);
});

test("at 390 x 844, Import and Save share the Saved row, and nothing scrolls sideways", async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const box = (selector) => page.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });
  const noSideways = () => page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth);
  const importBox = await box("#import-file");
  const saveBox = await box("#save");
  assert.ok(Math.abs(importBox.top - saveBox.top) < 1 && Math.abs(importBox.bottom - saveBox.bottom) < 1, "one line");
  assert.ok(importBox.right <= saveBox.left, "Import before Save");
  assert.ok(saveBox.right <= 390, "Save inside the screen");
  assert.equal(await noSideways(), true);

  // A long file name stays on its row.
  await importByInput(page, file(`${"a".repeat(60)}.json`, '{"threads": 33}'));
  await waitForText(page, "#count", "33 threads");
  assert.deepEqual(await savedList(page), [{ text: `${"a".repeat(40)}
Not saved yet`, pressed: "true" }]);
  assert.equal(await page.locator("#shared .item").evaluate((item) => item.scrollWidth <= item.clientWidth), true);
  assert.equal(await noSideways(), true);
  assert.deepEqual(errors, []);
});

/** The JSON tab of the Export dialog, open. */
async function openJsonTab(page) {
  await page.locator("#export").click();
  await page.waitForFunction(() => document.getElementById("export-dialog").open);
  await page.locator("#export-dialog").getByRole("button", { name: "JSON", exact: true }).click();
  return page.getByRole("textbox", { name: "JSON", exact: true });
}
const applyButton = (page) => page.locator("#export-dialog").getByRole("button", { name: "Apply", exact: true });
const JSON_UNREADABLE = "This JSON can't be read.";

test("the JSON tab is a text area with its own text, and Apply is hidden", async (t) => {
  const { page, errors } = await open(t);
  const area = await openJsonTab(page);
  assert.equal(await area.inputValue(), jsonText(blueHour));
  assert.equal(await applyButton(page).isVisible(), false);
  assert.equal(await page.locator("#export-dialog pre.code").isVisible(), false);
  assert.deepEqual(errors, []);
});

test("Apply opens the edited JSON as the shared setting and the dialog stays", async (t) => {
  const { page, errors } = await open(t);
  const area = await openJsonTab(page);
  const copyClass = (name) => page.locator("#copy-text").evaluate((b, n) => b.classList.contains(n), name);
  assert.equal(await copyClass("primary"), true);
  assert.equal(await copyClass("ghost"), false);
  await area.fill('{"threads": 33}');
  assert.equal(await applyButton(page).isVisible(), true);
  assert.equal(await copyClass("primary"), false);
  assert.equal(await copyClass("ghost"), true);
  await applyButton(page).click();
  assert.equal(await copyClass("primary"), true);
  assert.equal(await copyClass("ghost"), false);
  assert.deepEqual(await savedList(page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);
  assert.equal(await text(page, "#count"), "33 threads");
  assert.equal(await page.locator("#export-dialog").evaluate((d) => d.open), true);
  assert.equal(await area.inputValue(), jsonText({ ...blueHour, threads: 33 }));
  assert.equal(await applyButton(page).isVisible(), false);
  await area.fill('{"threads": 34}');
  await page.locator("#export-dialog").getByRole("button", { name: "HTML", exact: true }).click();
  assert.equal(await copyClass("primary"), true);
  assert.equal(await copyClass("ghost"), false);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  await page.locator('[data-preset="blue-hour"]').click();
  assert.equal(await slider(page, "Number of threads"), "56");
  assert.deepEqual(errors, []);
});

test("text that is not a JSON setting says so and changes nothing", async (t) => {
  const { page, errors } = await open(t);
  const area = await openJsonTab(page);
  for (const bad of ["{bad", toCode({ ...blueHour, threads: 33 })]) {
    await area.fill(bad);
    await applyButton(page).click();
    await waitForText(page, "#export-json-error", JSON_UNREADABLE);
    assert.equal(await area.inputValue(), bad);
    assert.equal(await page.locator('[data-preset="blue-hour"]').getAttribute("aria-pressed"), "true");
  }
  await area.fill("{}");
  await waitForText(page, "#export-json-error", "");
  assert.equal(await text(page, "#count"), "56 threads");
  assert.deepEqual(errors, []);
});

test("Copy takes the edited text, and Download waits for Apply", async (t) => {
  const { page, errors } = await open(t, { permissions: ["clipboard-read", "clipboard-write"] });
  const area = await openJsonTab(page);
  const download = page.locator("#export-download");
  assert.equal(await download.isEnabled(), true);
  await area.fill('{"threads": 33}');
  assert.equal(await download.isEnabled(), false);
  await page.locator("#copy-text").click();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n"), '{"threads": 33}');
  await applyButton(page).click();
  assert.equal(await download.isEnabled(), true);
  assert.deepEqual(errors, []);
});

test("unapplied edits are dropped on a tab change and on closing", async (t) => {
  const { page, errors } = await open(t);
  const area = await openJsonTab(page);
  await area.fill('{"threads": 33}');
  await page.locator("#export-dialog").getByRole("button", { name: "HTML", exact: true }).click();
  await page.locator("#export-dialog").getByRole("button", { name: "JSON", exact: true }).click();
  assert.equal(await area.inputValue(), jsonText(blueHour));
  assert.equal(await applyButton(page).isVisible(), false);
  await area.fill("{bad");
  await applyButton(page).click();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  await openJsonTab(page);
  assert.equal(await area.inputValue(), jsonText(blueHour));
  assert.equal(await text(page, "#export-json-error"), "");
  assert.equal(await text(page, "#count"), "56 threads");
  assert.deepEqual(errors, []);
});

test("at 390 x 844, the JSON area fits the dialog and nothing scrolls sideways", async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const area = await openJsonTab(page);
  const fits = await page.evaluate(() => {
    const dialog = document.getElementById("export-dialog").getBoundingClientRect();
    const box = document.getElementById("export-json").getBoundingClientRect();
    return box.left >= dialog.left && box.right <= dialog.right && document.scrollingElement.scrollWidth <= innerWidth;
  });
  assert.equal(fits, true);
  await area.fill('{"threads": 33}');
  assert.equal(await applyButton(page).isVisible(), true);
  assert.deepEqual(errors, []);
});
