import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { launch, openPlayground, closeAll } from "./browser.mjs";
import { startingSettings, toCode } from "../../playground/settings.js";
import { buildLink, htmlSnippet, npmSnippet, jsonText, claudeText } from "../../playground/export.js";

let browser;
before(async () => {
  browser = await launch();
});
after(closeAll);

const blueHour = startingSettings("blue-hour");
const afterglow = startingSettings("afterglow");
const JSON_LINE = "Use it with createRibbon({ target, ...settings }). In TypeScript: ...(settings as RibbonOptions).";

/**
 * Opens the playground in a fresh context (a clean localStorage and
 * clipboard rights), closed when the test ends. The ribbon starts paused
 * (reduced motion), which leaves SwiftShader's time to the page. `init` runs
 * before the page's own script.
 */
async function open(t, { init, path, ...options } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 800 }, reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"], ...options,
  });
  t.after(() => context.close());
  if (init) await context.addInitScript(init);
  const opened = await openPlayground(browser, { context, path });
  return { ...opened, origin: new URL(opened.page.url()).origin };
}

/** Sets a slider or a color the way a drag or a pick does: a new value, then an input event. */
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
const blockButton = (page, id) => page.locator(`.blocks button[data-block="${id}"]`);
const tab = (page, name) => page.locator("#export-dialog .segmented").getByRole("button", { name, exact: true });
const isOpen = (page) => page.locator("#export-dialog").evaluate((dialog) => dialog.open);
/** Waits until the focus is back on Export (the dialog's close event comes a task after it closes). */
const focusBack = (page) => page.waitForFunction(() => document.activeElement?.id === "export", null, { timeout: 2000 });
/** The clipboard's text. Windows keeps line ends as \r\n there, whatever was written. */
const clipboard = async (page) => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");

/** The rows under the Saved label, in order, as drawn: their text and whether they are selected. */
const savedList = (page) => page.evaluate(() =>
  [...document.querySelectorAll("#shared .item, #saved .item")]
    .filter((item) => item.getClientRects().length > 0)
    .map((item) => ({ text: item.innerText.trim(), pressed: item.getAttribute("aria-pressed") })));

async function openExport(page) {
  await page.locator("#export").click();
  await page.waitForFunction(() => document.getElementById("export-dialog").open);
}

async function closeExport(page) {
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
}

/** Clicks a Copy button and waits until it says what happened. */
async function copy(page, selector, label = "Copied") {
  await page.locator(selector).click();
  await page.waitForFunction(([s, l]) => document.querySelector(s).textContent === l, [selector, label]);
}

/** Opens a code with the import field. */
async function importCode(page, value) {
  await page.locator("#import-text").fill(value);
  await page.getByRole("button", { name: "Open", exact: true }).click();
}

/**
 * Sets the address's hash, as a link pasted into a tab already on /senja
 * does, and waits until the page's own hashchange listeners have run.
 */
const setHash = (page, hash) => page.evaluate((next) => new Promise((resolve) => {
  addEventListener("hashchange", () => setTimeout(resolve), { once: true });
  location.hash = next;
}), hash);

test("Export sits after Pause and opens a dialog titled with the selected entry", async (t) => {
  const { page, errors } = await open(t);
  const button = page.locator("#export");
  assert.equal(await page.locator("#pause + #export").count(), 1);
  assert.equal(await button.getAttribute("class"), "primary");
  assert.equal(await button.textContent(), "Export");
  assert.equal(await page.locator("#export-dialog").isVisible(), false);

  await openExport(page);
  assert.equal(await page.locator("#export-dialog").evaluate((dialog) => dialog.matches(":modal")), true);
  assert.equal(await text(page, "#export-title"), 'Export "Blue Hour"');
  assert.equal(await pressed(tab(page, "HTML")), "true");
  assert.deepEqual(errors, []);
});

test("every tab gives export.js's text, for the block and the entry on screen", async (t) => {
  const { page, errors, origin } = await open(t);
  await openExport(page);
  assert.equal(await text(page, "#export-text"), htmlSnippet(blueHour, "header"));
  assert.equal(await text(page, "#export-link"), buildLink(origin, toCode(blueHour), "header"));
  assert.equal(await text(page, "#export-code"), toCode(blueHour));
  await closeExport(page);

  const edited = { ...blueHour, threads: 90 };
  await setValue(page, "Number of threads", 90);
  await openExport(page);
  await tab(page, "npm").click();
  assert.equal(await pressed(tab(page, "npm")), "true");
  assert.equal(await pressed(tab(page, "HTML")), "false");
  assert.equal(await text(page, "#export-text"), npmSnippet(edited, "header", "blue-hour"));
  await closeExport(page);

  await blockButton(page, "footer").click();
  await openExport(page);
  await tab(page, "HTML").click();
  assert.equal(await text(page, "#export-text"), htmlSnippet(edited, "footer"));
  assert.equal(await text(page, "#export-link"), buildLink(origin, toCode(edited), "footer"));
  await tab(page, "Claude Code").click();
  assert.equal(await text(page, "#export-text"), claudeText({ settings: edited, block: "footer", name: "Blue Hour", origin }));
  assert.deepEqual(errors, []);
});

test("the JSON tab: the full settings, the TypeScript line and Download", async (t) => {
  const { page, errors } = await open(t);
  await openExport(page);
  const download = page.locator("#export-download");
  const line = page.getByText(JSON_LINE, { exact: true });
  for (const name of ["HTML", "npm", "Claude Code"]) {
    await tab(page, name).click();
    assert.equal(await download.isVisible(), false, `no Download on ${name}`);
    assert.equal(await page.locator("#export-json").isVisible(), false, `no JSON area on ${name}`);
    assert.equal(await line.isVisible(), false, `no JSON line on ${name}`);
  }

  await tab(page, "JSON").click();
  assert.equal(await page.locator("#export-json").inputValue(), jsonText(blueHour));
  assert.equal(await line.isVisible(), true);
  assert.equal(await download.isVisible(), true);
  assert.equal(await download.textContent(), "Download");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(file.suggestedFilename(), "blue-hour.json");
  const content = await readFile(await file.path(), "utf8");
  assert.equal(content, `${jsonText(blueHour)}\n`);
  assert.deepEqual(JSON.parse(content), blueHour);
  assert.deepEqual(errors, []);
});

test("Copy puts the text on the clipboard and says Copied for 1.5 s", async (t) => {
  const { page, errors } = await open(t);
  await openExport(page);
  const started = Date.now();
  await copy(page, "#copy-code");
  assert.equal(await clipboard(page), toCode(blueHour));
  // The label must still be there 1.4 s after the click, and gone within 6 s (no tight upper bound: a slow machine may be late).
  await page.waitForTimeout(Math.max(0, 1400 - (Date.now() - started)));
  assert.equal(await page.locator("#copy-code").textContent(), "Copied", "still Copied 1.4 s after the click");
  await page.waitForFunction(() => document.getElementById("copy-code").textContent === "Copy", null, { timeout: 6000 });

  await copy(page, "#copy-text");
  assert.equal(await clipboard(page), htmlSnippet(blueHour, "header"));
  assert.deepEqual(errors, []);
});

test("without a working clipboard API, Copy uses execCommand, then asks for the keys", async (t) => {
  const { page, errors } = await open(t, {
    init: () => {
      Clipboard.prototype.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
    },
  });
  await openExport(page);
  await copy(page, "#copy-code");
  assert.equal(await clipboard(page), toCode(blueHour));

  // No clipboard API at all, as on a phone opening the page over http.
  await page.evaluate(() => Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => undefined }));
  await copy(page, "#copy-link");

  // Both fail: the text is left selected, and the button says which keys to press.
  await page.evaluate(() => { document.execCommand = () => false; });
  const keys = await page.evaluate(() =>
    (/mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform ?? navigator.platform ?? "") ? "Press ⌘C" : "Press Ctrl+C"));
  await copy(page, "#copy-text", keys);
  assert.equal(await page.evaluate(() => getSelection().toString()), htmlSnippet(blueHour, "header"));
  assert.deepEqual(errors, []);
});

test("on Chromium for macOS, which names its platform \"macOS\", the keys to press are ⌘C", async (t) => {
  const { page, errors } = await open(t, {
    init: () => {
      Object.defineProperty(Navigator.prototype, "userAgentData", { configurable: true, get: () => ({ platform: "macOS" }) });
      Clipboard.prototype.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
      Document.prototype.execCommand = () => false;
    },
  });
  await openExport(page);
  await copy(page, "#copy-code", "Press ⌘C");
  assert.deepEqual(errors, []);
});

test("an exported link opens the same setting, on its block, as a Shared setting", async (t) => {
  const { page, context, errors, origin } = await open(t);
  const edited = { ...blueHour, threads: 90, twist: 2.2 };
  await setValue(page, "Number of threads", 90);
  await setValue(page, "Twist", 2.2);
  await blockButton(page, "footer").click();
  await openExport(page);
  await tab(page, "JSON").click();
  const original = await page.locator("#export-json").inputValue();
  await copy(page, "#copy-link");
  const link = await clipboard(page);
  assert.equal(link, buildLink(origin, toCode(edited), "footer"));

  const second = await openPlayground(browser, { context, path: link.slice(origin.length) });
  const other = second.page;
  assert.deepEqual((await savedList(other))[0], { text: "Shared setting\nNot saved yet", pressed: "true" });
  assert.equal(await pressed(preset(other, "blue-hour")), "false");
  assert.equal(await pressed(blockButton(other, "footer")), "true");
  assert.equal(await other.evaluate(() => location.hash), "");
  assert.equal(await other.evaluate(() => location.pathname), "/senja");
  assert.equal(await text(other, "#count"), "90 threads, Shared setting");
  await openExport(other);
  assert.equal(await text(other, "#export-title"), 'Export "Shared setting"');
  await tab(other, "JSON").click();
  assert.equal(await other.locator("#export-json").inputValue(), original);
  await closeExport(other);

  // The address was cleaned: a reload opens the page as usual.
  await other.reload();
  assert.deepEqual(await savedList(other), []);
  assert.equal(await pressed(preset(other, "blue-hour")), "true");
  assert.equal(await pressed(blockButton(other, "header")), "true");

  // A setting equal to a starting point still opens as shared.
  const third = await openPlayground(browser, { context, path: `/senja#code=${toCode(afterglow)}&block=section` });
  assert.deepEqual(await savedList(third.page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);
  assert.equal(await pressed(preset(third.page, "afterglow")), "false");
  assert.equal(await pressed(blockButton(third.page, "section")), "true");
  assert.deepEqual(errors, []);
  assert.deepEqual(second.errors, []);
  assert.deepEqual(third.errors, []);
});

test("a link that can't be read opens the page as usual, with a note until the next action", async (t) => {
  const { page, errors } = await open(t, { path: "/senja#code=s1.!!!&block=nav" });
  assert.equal(await text(page, "#saved-note"), "This link's setting can't be read.");
  assert.equal(await pressed(preset(page, "blue-hour")), "true");
  assert.equal(await pressed(blockButton(page, "header")), "true");
  assert.deepEqual(await savedList(page), []);
  assert.equal(await page.evaluate(() => location.hash), "");
  await blockButton(page, "section").click();
  assert.equal(await text(page, "#saved-note"), "Save a setting to keep it in this browser.");
  assert.deepEqual(errors, []);
});

test("a link pasted into a tab already open on /senja opens its setting, on its block", async (t) => {
  const { page, errors, origin } = await open(t);
  assert.equal(await pressed(preset(page, "blue-hour")), "true");
  assert.equal(await pressed(blockButton(page, "header")), "true");
  const edited = { ...afterglow, threads: 90 };
  await setHash(page, new URL(buildLink(origin, toCode(edited), "footer")).hash);

  assert.deepEqual(await savedList(page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);
  assert.equal(await pressed(preset(page, "blue-hour")), "false");
  assert.equal(await pressed(blockButton(page, "footer")), "true");
  assert.equal(await pressed(blockButton(page, "header")), "false");
  assert.equal(await page.evaluate(() => location.hash), "");
  assert.equal(await page.evaluate(() => location.pathname), "/senja");
  assert.equal(await text(page, "#count"), "90 threads, Shared setting");
  await openExport(page);
  await tab(page, "JSON").click();
  assert.equal(await page.locator("#export-json").inputValue(), jsonText(edited));
  await closeExport(page);

  // A second link replaces it, and the address was cleaned: a reload opens the page as usual.
  await setHash(page, new URL(buildLink(origin, toCode({ ...blueHour, threads: 120 }), "section")).hash);
  assert.deepEqual(await savedList(page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);
  assert.equal(await text(page, "#count"), "120 threads, Shared setting");
  assert.equal(await pressed(blockButton(page, "section")), "true");
  await page.reload();
  assert.deepEqual(await savedList(page), []);
  assert.equal(await pressed(preset(page, "blue-hour")), "true");
  assert.deepEqual(errors, []);
});

test("a link that can't be read, pasted into an open tab, shows the note and changes nothing else", async (t) => {
  const { page, errors } = await open(t);
  await setValue(page, "Number of threads", 90);
  await setHash(page, "#code=s1.!!!&block=footer");
  assert.equal(await text(page, "#saved-note"), "This link's setting can't be read.");
  assert.deepEqual(await savedList(page), []);
  assert.equal(await pressed(preset(page, "blue-hour")), "true");
  assert.equal(await pressed(blockButton(page, "header")), "true");
  assert.equal(await slider(page, "Number of threads"), "90");
  assert.equal(await text(page, "#count"), "90 threads, Blue Hour");
  assert.equal(await page.evaluate(() => location.hash), "");
  assert.deepEqual(errors, []);
});

test("Open a code with a pasted link selects the link's block too", async (t) => {
  const { page, errors, origin } = await open(t);
  await openExport(page);
  await importCode(page, buildLink(origin, toCode({ ...blueHour, threads: 120 }), "footer"));
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.deepEqual(await savedList(page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);
  assert.equal(await slider(page, "Number of threads"), "120");
  assert.equal(await pressed(blockButton(page, "footer")), "true");
  assert.equal(await pressed(blockButton(page, "header")), "false");

  // A link with an unknown block, or a short code, leaves the block as it is.
  await openExport(page);
  await importCode(page, `${origin}/senja#code=${toCode(afterglow)}&block=nav`);
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.equal(await pressed(blockButton(page, "footer")), "true");
  await openExport(page);
  await importCode(page, toCode({ ...blueHour, threads: 7 }));
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.equal(await slider(page, "Number of threads"), "7");
  assert.equal(await pressed(blockButton(page, "footer")), "true");
  assert.deepEqual(errors, []);
});

test("Open a code: JSON, a refused text, and a second import that replaces the first", async (t) => {
  const { page, errors, origin } = await open(t);
  await openExport(page);
  await importCode(page, '{"background": "#ABC", "threads": 3}');
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  await focusBack(page);
  assert.deepEqual(await savedList(page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);
  assert.equal(await pressed(preset(page, "blue-hour")), "false");
  assert.equal(await slider(page, "Number of threads"), "3");
  assert.equal(await page.getByLabel("Background", { exact: true }).inputValue(), "#aabbcc");
  assert.equal(await text(page, "#count"), "3 threads, Shared setting");

  // Reset brings back the imported state; the row can't be renamed before it is saved.
  await setValue(page, "Number of threads", 40);
  await page.locator("#reset").click();
  assert.equal(await slider(page, "Number of threads"), "3");
  await page.locator("#shared .name").click();
  await page.locator("#shared .name").click();
  assert.equal(await page.locator("input.rename").count(), 0);

  // A text that is not a setting changes nothing.
  await openExport(page);
  await importCode(page, "hello");
  assert.equal(await text(page, "#import-error"), "This code can't be read.");
  assert.equal(await isOpen(page), true);
  await closeExport(page);
  assert.equal(await slider(page, "Number of threads"), "3");
  assert.deepEqual(await savedList(page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);

  // A second import, here a link, replaces the shared entry, on the link's block.
  await openExport(page);
  assert.equal(await text(page, "#import-error"), "");
  await importCode(page, buildLink(origin, toCode({ ...blueHour, threads: 120 }), "footer"));
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.deepEqual(await savedList(page), [{ text: "Shared setting\nNot saved yet", pressed: "true" }]);
  assert.equal(await slider(page, "Number of threads"), "120");
  assert.equal(await page.getByLabel("Background", { exact: true }).inputValue(), blueHour.background);
  assert.equal(await pressed(blockButton(page, "footer")), "true");
  assert.deepEqual(errors, []);
});

test("Save on the Shared setting makes a saved entry, ready to name", async (t) => {
  const { page, errors } = await open(t);
  await openExport(page);
  await importCode(page, '{"threads": 3}');
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  assert.equal(await page.locator("#save").getAttribute("title"), "Save as a new setting");
  await page.locator("#save").click();
  const field = page.locator("#saved input.rename");
  await field.waitFor();
  assert.equal(await field.inputValue(), "Shared setting");
  assert.equal(await field.evaluate((input) => input === document.activeElement), true);
  await page.keyboard.press("Enter");
  assert.deepEqual(await savedList(page), [{ text: "Shared setting", pressed: "true" }]);
  assert.equal(await slider(page, "Number of threads"), "3");
  assert.equal(await page.locator("#save").isDisabled(), true);

  // The name is taken now: the next one gets a number.
  await openExport(page);
  await importCode(page, '{"threads": 4}');
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  await page.locator("#save").click();
  await field.waitFor();
  assert.equal(await field.inputValue(), "Shared setting 2");
  await page.keyboard.press("Enter");
  assert.deepEqual(await savedList(page), [{ text: "Shared setting", pressed: "false" }, { text: "Shared setting 2", pressed: "true" }]);

  await page.reload();
  assert.deepEqual((await savedList(page)).map((row) => row.text), ["Shared setting", "Shared setting 2"]);
  assert.deepEqual(errors, []);
});

test("pressing Export during a rename keeps the name, and the title uses it", async (t) => {
  const { page, errors } = await open(t);
  await page.locator("#save").click();
  await page.locator("#saved input.rename").waitFor();
  await page.keyboard.type("Dawn");
  await openExport(page);
  assert.equal(await text(page, "#export-title"), 'Export "Dawn"');
  await closeExport(page);
  assert.deepEqual(await savedList(page), [{ text: "Dawn", pressed: "true" }]);
  assert.deepEqual(errors, []);
});

test("a click that comes with no blur first, as on iOS, still keeps the typed name", async (t) => {
  const { page, errors } = await open(t);
  // element.click() leaves the focus in the field: no blur fires before the click acts.
  const clickWithoutBlur = (selector) => page.locator(selector).evaluate((button) => button.click());
  const field = page.locator("#saved input.rename");
  await page.locator("#save").click();
  await field.waitFor();
  await page.keyboard.type("Dawn");
  await clickWithoutBlur("#export");
  assert.equal(await text(page, "#export-title"), 'Export "Dawn"');
  await closeExport(page);

  await page.locator("#saved .item .name").click();
  await field.waitFor();
  await page.keyboard.type("Dusk");
  await clickWithoutBlur('[data-preset="nacreous-cloud"]');
  assert.equal(await field.count(), 0);
  assert.deepEqual(await savedList(page), [{ text: "Dusk", pressed: "false" }]);
  assert.equal(await pressed(preset(page, "nacreous-cloud")), "true");
  assert.deepEqual(errors, []);
});

test("Escape and the close button close the dialog, and the focus goes back to Export", async (t) => {
  const { page, errors } = await open(t);
  await openExport(page);
  await closeExport(page);
  await focusBack(page);

  await openExport(page);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.waitForFunction(() => !document.getElementById("export-dialog").open);
  await focusBack(page);
  assert.deepEqual(errors, []);
});

test("at 390 x 844, the dialog fits, and a long code scrolls inside its block", async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await preset(page, "afterglow").click();
  await openExport(page);
  const fits = () => page.evaluate(() => {
    const box = document.getElementById("export-dialog").getBoundingClientRect();
    return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
  });
  const noSideways = () => page.evaluate(() => {
    const dialog = document.getElementById("export-dialog");
    return document.scrollingElement.scrollWidth <= innerWidth && dialog.scrollWidth <= dialog.clientWidth;
  });
  assert.equal(await fits(), true, "the dialog fits the viewport");
  assert.equal(await noSideways(), true, "no sideways scroll");

  await tab(page, "Claude Code").click();
  const block = page.locator("#export-dialog pre.code");
  assert.equal(await block.getAttribute("tabindex"), "0");
  // A tab stop has a name.
  assert.equal(await page.getByRole("region", { name: "Code", exact: true }).evaluate((el) => el.matches("#export-dialog pre.code")), true);
  assert.ok(await block.evaluate((pre) => pre.scrollWidth > pre.clientWidth), "the code block scrolls inside itself");
  assert.equal(await fits(), true, "the dialog still fits");
  assert.equal(await noSideways(), true, "still no sideways scroll");
  assert.deepEqual(errors, []);
});
