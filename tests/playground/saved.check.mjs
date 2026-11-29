import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, openPlayground, closeAll } from "./browser.mjs";

let browser;
before(async () => {
  browser = await launch();
});
after(closeAll);

/**
 * Opens the playground in a fresh context (so a clean localStorage), closed
 * when the test ends. The ribbon starts paused (reduced motion): these checks
 * only need it to follow the settings, and a paused ribbon leaves SwiftShader's
 * time to the page. `init` runs before the page's own script.
 */
async function open(t, { init, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  if (init) await context.addInitScript(init);
  return openPlayground(browser, { context });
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
const names = (page) => page.locator("#saved .item .name").allTextContents();
const exactly = (name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
const rowNamed = (page, name) => page.locator("#saved .saved-row").filter({ has: page.locator(".name", { hasText: exactly(name) }) });
const pressed = (locator) => locator.getAttribute("aria-pressed");
const preset = (page, id) => page.locator(`[data-preset="${id}"]`);
const field = (page) => page.locator("#saved input.rename");

/** Saves what is on screen, then types the name over the default one (or keeps it). */
async function saveAs(page, name) {
  await page.locator("#save").click();
  await field(page).waitFor();
  if (name !== undefined) await page.keyboard.type(name);
  await page.keyboard.press("Enter");
  await field(page).waitFor({ state: "detached" });
}

/** The opacity a row action is drawn with: its own times its ancestors'. */
const drawnOpacity = (locator) => locator.evaluate((el) => {
  let opacity = 1;
  for (let node = el; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
  return opacity;
});

test("the empty list says how to keep a setting", async (t) => {
  const { page, errors } = await open(t);
  assert.equal(await text(page, "#saved-note"), "Save a setting to keep it in this browser.");
  assert.equal(await page.locator("#saved .saved-row").count(), 0);
  assert.equal(await page.locator("#save").isDisabled(), false);
  assert.equal(await page.locator("#save").getAttribute("title"), "Save as a new setting");
  assert.deepEqual(errors, []);
});

test("Save on a starting point makes a new entry ready to name, and the starting point goes back", async (t) => {
  const { page, errors } = await open(t);
  await setValue(page, "Number of threads", 90);
  await page.locator("#save").click();
  assert.deepEqual(await names(page), ["Blue Hour 2"]);
  assert.equal(await pressed(page.locator("#saved .item")), "true");
  assert.equal(await pressed(preset(page, "blue-hour")), "false");
  const focused = await page.evaluate(() => {
    const a = document.activeElement;
    return { rename: a.matches("#saved input.rename"), value: a.value, start: a.selectionStart, end: a.selectionEnd,
      label: a.getAttribute("aria-label"), max: a.getAttribute("maxlength") };
  });
  assert.deepEqual(focused, { rename: true, value: "Blue Hour 2", start: 0, end: 11, label: "Name", max: "40" });

  await page.keyboard.type("Hero");
  await page.keyboard.press("Enter");
  assert.equal(await field(page).count(), 0);
  assert.deepEqual(await names(page), ["Hero"]);
  assert.equal(await text(page, "#count"), "90 threads, Hero");
  assert.equal(await page.locator("#reset").getAttribute("title"), 'Restores "Hero" to its last save');
  assert.equal(await page.locator("#saved-note").isHidden(), true);

  await preset(page, "blue-hour").click();
  assert.equal(await slider(page, "Number of threads"), "56");
  assert.equal(await text(page, "#count"), "56 threads, Blue Hour");
  assert.equal(await page.locator("#reset").getAttribute("title"), 'Restores "Blue Hour" to its original state');
  assert.equal(await pressed(rowNamed(page, "Hero").locator(".item")), "false");

  // The default name takes the lowest free number from 2.
  await saveAs(page);
  await preset(page, "blue-hour").click();
  await saveAs(page);
  assert.deepEqual(await names(page), ["Hero", "Blue Hour 2", "Blue Hour 3"]);
  assert.deepEqual(errors, []);
});

test("saved entries are kept after a reload", async (t) => {
  const { page, errors } = await open(t);
  await setValue(page, "Number of threads", 90);
  await saveAs(page, "Hero");
  await page.reload();
  assert.deepEqual(await names(page), ["Hero"]);
  assert.equal(await pressed(preset(page, "blue-hour")), "true");
  assert.equal(await slider(page, "Number of threads"), "56");
  await rowNamed(page, "Hero").locator(".item").click();
  assert.equal(await slider(page, "Number of threads"), "90");
  assert.equal(await text(page, "#count"), "90 threads, Hero");
  assert.deepEqual(errors, []);
});

test("Save on a saved entry writes it, and there is nothing to save when it is unchanged", async (t) => {
  const { page, errors } = await open(t);
  await setValue(page, "Number of threads", 90);
  await saveAs(page, "Hero");
  const save = page.locator("#save");
  assert.equal(await save.isDisabled(), true);
  assert.equal(await save.getAttribute("title"), "Nothing to save");

  await setValue(page, "Twist", 2.2);
  assert.equal(await save.isDisabled(), false);
  assert.equal(await save.getAttribute("title"), 'Save changes to "Hero"');
  await save.click();
  assert.equal(await save.isDisabled(), true);
  assert.equal(await save.getAttribute("title"), "Nothing to save");
  assert.deepEqual(await names(page), ["Hero"]);

  await page.reload();
  await rowNamed(page, "Hero").locator(".item").click();
  assert.equal(await slider(page, "Twist"), "2.2");
  assert.equal(await slider(page, "Number of threads"), "90");
  assert.equal(await save.isDisabled(), true);
  assert.deepEqual(errors, []);
});

test("a save keeps the two free colors, also on Afterglow", async (t) => {
  const { page, errors } = await open(t);
  await saveAs(page, "Hero");
  const save = page.locator("#save");
  await page.getByRole("button", { name: "Color and light" }).click();
  const colors = page.getByRole("group", { name: "Colors" });
  await colors.getByRole("button", { name: "Afterglow" }).click();
  await save.click();
  assert.equal(await save.isDisabled(), true);
  // On Afterglow the edge colors are dimmed: a change is still a change to save.
  await setValue(page, "Color of the other edge", "#123456");
  assert.equal(await save.isDisabled(), false);
  await save.click();
  assert.equal(await save.isDisabled(), true);

  await page.reload();
  await rowNamed(page, "Hero").locator(".item").click();
  await page.getByRole("button", { name: "Color and light" }).click();
  assert.equal(await pressed(colors.getByRole("button", { name: "Afterglow" })), "true");
  await colors.getByRole("button", { name: "Free" }).click();
  assert.equal(await page.getByLabel("Color of one edge", { exact: true }).inputValue(), "#86a6dc");
  assert.equal(await page.getByLabel("Color of the other edge", { exact: true }).inputValue(), "#123456");
  assert.deepEqual(errors, []);
});

test("Reset on a saved entry brings back its last save", async (t) => {
  const { page, errors } = await open(t);
  await setValue(page, "Number of threads", 90);
  await saveAs(page, "Hero");
  await setValue(page, "Number of threads", 120);
  assert.equal(await text(page, "#count"), "120 threads, Hero");
  await page.locator("#reset").click();
  assert.equal(await slider(page, "Number of threads"), "90");
  assert.equal(await text(page, "#count"), "90 threads, Hero");
  assert.equal(await page.locator("#save").isDisabled(), true);
  assert.deepEqual(errors, []);
});

test("rename: the pencil, the name of the selected row, Escape, an empty name, clicking away, 40 characters", async (t) => {
  const { page, errors } = await open(t);
  await saveAs(page, "Hero");
  await preset(page, "blue-hour").click();
  await saveAs(page, "Other");
  const hero = rowNamed(page, "Hero");

  // The pencil opens the field, on a row that is not selected too. Escape keeps the old name.
  await hero.getByRole("button", { name: "Rename Hero" }).click();
  assert.equal(await field(page).inputValue(), "Hero");
  assert.equal(await field(page).evaluate((input) => input === document.activeElement), true);
  await page.keyboard.type("Nope");
  await page.keyboard.press("Escape");
  assert.equal(await field(page).count(), 0);
  assert.deepEqual(await names(page), ["Hero", "Other"]);

  // An empty name keeps the old one.
  await hero.getByRole("button", { name: "Rename Hero" }).click();
  await page.keyboard.press("Backspace");
  assert.equal(await field(page).inputValue(), "");
  await page.keyboard.press("Enter");
  assert.deepEqual(await names(page), ["Hero", "Other"]);

  // The name of a row that is not selected selects it; the name of the selected row opens the field.
  await hero.locator(".name").click();
  assert.equal(await pressed(hero.locator(".item")), "true");
  assert.equal(await field(page).count(), 0);
  await hero.locator(".name").click();
  assert.equal(await field(page).inputValue(), "Hero");

  // Clicking a starting point mid-rename keeps the typed name, then selects it.
  await page.keyboard.type("Warm");
  await preset(page, "nacreous-cloud").click();
  assert.equal(await field(page).count(), 0);
  assert.deepEqual(await names(page), ["Warm", "Other"]);
  assert.equal(await pressed(preset(page, "nacreous-cloud")), "true");

  // Clicking another saved row mid-rename keeps the typed name, then selects that row.
  await rowNamed(page, "Other").getByRole("button", { name: "Rename Other" }).click();
  await page.keyboard.type("Second");
  await rowNamed(page, "Warm").locator(".name").click();
  assert.deepEqual(await names(page), ["Warm", "Second"]);
  assert.equal(await pressed(rowNamed(page, "Warm").locator(".item")), "true");
  assert.equal(await field(page).count(), 0);

  // At most 40 characters.
  await rowNamed(page, "Second").getByRole("button", { name: "Rename Second" }).click();
  await page.keyboard.type("x".repeat(45));
  assert.equal(await field(page).inputValue(), "x".repeat(40));
  await page.keyboard.press("Enter");
  assert.deepEqual(await names(page), ["Warm", "x".repeat(40)]);

  await page.reload();
  assert.deepEqual(await names(page), ["Warm", "x".repeat(40)]);
  assert.deepEqual(errors, []);
});

test("Delete takes two clicks, and deleting the selected entry selects its starting point", async (t) => {
  const { page, errors } = await open(t);
  await saveAs(page, "Hero");
  await preset(page, "nacreous-cloud").click();
  await saveAs(page, "Pearl");
  const hero = rowNamed(page, "Hero");
  const cross = hero.getByRole("button", { name: "Delete Hero" });
  const confirm = hero.getByRole("button", { name: "Delete", exact: true });

  // The × turns into Delete; Escape brings the × back.
  await cross.click();
  assert.equal(await confirm.isVisible(), true);
  assert.equal(await cross.isVisible(), false);
  assert.equal(await confirm.evaluate((button) => button === document.activeElement), true);
  assert.equal(await confirm.evaluate((button) => button.className), "danger");
  await page.keyboard.press("Escape");
  assert.equal(await cross.isVisible(), true);
  assert.equal(await confirm.isVisible(), false);

  // Clicking elsewhere and moving the focus away cancel it too.
  await cross.click();
  await page.locator(".brand").click();
  assert.equal(await confirm.isVisible(), false);
  await cross.click();
  await page.keyboard.press("Tab");
  assert.equal(await confirm.isVisible(), false);
  assert.deepEqual(await names(page), ["Hero", "Pearl"]);

  // × then Delete removes the row; the selected entry stays selected.
  await cross.click();
  await confirm.click();
  assert.deepEqual(await names(page), ["Pearl"]);
  assert.equal(await pressed(rowNamed(page, "Pearl").locator(".item")), "true");

  // Deleting the selected entry selects the starting point it came from.
  const pearl = rowNamed(page, "Pearl");
  await pearl.getByRole("button", { name: "Delete Pearl" }).click();
  await pearl.getByRole("button", { name: "Delete", exact: true }).click();
  assert.deepEqual(await names(page), []);
  assert.equal(await pressed(preset(page, "nacreous-cloud")), "true");
  assert.match(await text(page, "#count"), /, Nacreous Cloud$/);
  assert.equal(await text(page, "#saved-note"), "Save a setting to keep it in this browser.");

  await page.reload();
  assert.deepEqual(await names(page), []);
  assert.deepEqual(errors, []);
});

test("a second tab follows the list without a reload, and keeps its own unsaved changes", async (t) => {
  const first = await open(t);
  const second = await openPlayground(browser, { context: first.context });
  const page = first.page;
  const other = second.page;
  const waitIn = (target, fn, arg) => target.waitForFunction(fn, arg, { polling: 100 });

  await preset(page, "nacreous-cloud").click();
  await saveAs(page);
  await waitIn(other, () => document.querySelectorAll("#saved .saved-row").length === 1);
  assert.deepEqual(await names(other), ["Nacreous Cloud 2"]);

  // The second tab shows the entry. Saved again in the first tab, it shows the new save,
  // since the second tab has no changes of its own on it.
  await rowNamed(other, "Nacreous Cloud 2").locator(".item").click();
  await setValue(page, "Number of threads", 120);
  await page.locator("#save").click();
  await waitIn(other, () => document.getElementById("threads").value === "120");
  assert.equal(await other.locator("#save").isDisabled(), true);

  // Unsaved changes in the second tab are kept when the first renames the entry.
  await setValue(other, "Number of threads", 150);
  await rowNamed(page, "Nacreous Cloud 2").locator(".name").click();
  await page.keyboard.type("Pearl");
  await page.keyboard.press("Enter");
  await waitIn(other, () => document.querySelector("#saved .item .name")?.textContent === "Pearl");
  assert.equal(await slider(other, "Number of threads"), "150");
  assert.equal(await text(other, "#count"), "150 threads, Pearl");

  // Deleted in the first tab: the second selects the starting point it came from.
  const pearl = rowNamed(page, "Pearl");
  await pearl.getByRole("button", { name: "Delete Pearl" }).click();
  await pearl.getByRole("button", { name: "Delete", exact: true }).click();
  await waitIn(other, () => document.querySelectorAll("#saved .saved-row").length === 0);
  assert.equal(await pressed(preset(other, "nacreous-cloud")), "true");
  assert.match(await text(other, "#count"), /, Nacreous Cloud$/);
  assert.deepEqual(first.errors, []);
  assert.deepEqual(second.errors, []);
});

test("back from the back-forward cache, the list shows what other tabs changed meanwhile", async (t) => {
  const { page, errors } = await open(t);
  await saveAs(page, "Dawn");
  // Another tab renames it while this page sits in the cache, where no storage event reaches it.
  // Written from the page itself, which gets no storage event for its own writes either.
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("senja.playground.saved"));
    data.entries[0].name = "Dusk";
    localStorage.setItem("senja.playground.saved", JSON.stringify(data));
  });
  assert.deepEqual(await names(page), ["Dawn"]);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  assert.deepEqual(await names(page), ["Dusk"]);
  assert.equal(await text(page, "#count"), "56 threads, Dusk");
  assert.deepEqual(errors, []);
});

test("with storage blocked, saving works for the visit and the note says so", async (t) => {
  const { page, errors } = await open(t, {
    init: () => {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() { throw new DOMException("The operation is insecure.", "SecurityError"); },
      });
    },
  });
  const note = "This browser won't keep them after you close the page.";
  assert.equal(await text(page, "#saved-note"), note);
  await saveAs(page);
  assert.deepEqual(await names(page), ["Blue Hour 2"]);
  assert.equal(await text(page, "#saved-note"), note);
  assert.deepEqual(errors, []);
});

test("with storage full, Save says there is no room and adds nothing", async (t) => {
  const { page, errors } = await open(t, {
    init: () => {
      Storage.prototype.setItem = function () {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      };
    },
  });
  await setValue(page, "Number of threads", 90);
  await page.locator("#save").click();
  assert.equal(await text(page, "#saved-note"), "This browser has no room left to save.");
  assert.equal(await page.locator("#saved .saved-row").count(), 0);
  assert.equal(await field(page).count(), 0);
  assert.equal(await pressed(preset(page, "blue-hour")), "true");
  assert.equal(await slider(page, "Number of threads"), "90");
  // The notice goes with the next change.
  await setValue(page, "Number of threads", 91);
  assert.equal(await text(page, "#saved-note"), "Save a setting to keep it in this browser.");
  assert.deepEqual(errors, []);
});

test("with a mouse, row actions show on hover, on focus and on the selected row", async (t) => {
  const { page, errors } = await open(t);
  await saveAs(page, "Hero");
  await preset(page, "blue-hour").click();
  await saveAs(page, "Other");
  const hero = rowNamed(page, "Hero");
  const heroActions = [hero.getByRole("button", { name: "Rename Hero" }), hero.getByRole("button", { name: "Delete Hero" })];
  const otherActions = [rowNamed(page, "Other").getByRole("button", { name: "Rename Other" })];
  await page.mouse.move(5, 5);
  await page.evaluate(() => document.activeElement?.blur());
  for (const action of heroActions) assert.equal(await drawnOpacity(action), 0, "hidden on a row that is not selected");
  for (const action of otherActions) assert.equal(await drawnOpacity(action), 1, "shown on the selected row");
  await hero.hover();
  for (const action of heroActions) assert.equal(await drawnOpacity(action), 1, "shown on hover");
  await page.mouse.move(5, 5);
  await hero.locator(".item").focus();
  for (const action of heroActions) assert.equal(await drawnOpacity(action), 1, "shown on focus within");
  assert.deepEqual(errors, []);
});

test("on a touch screen at 390 px, every row shows its actions and the page does not scroll sideways", async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await saveAs(page, "A name that is exactly forty characters!");
  await preset(page, "blue-hour").click();
  const row = page.locator("#saved .saved-row").first();
  assert.equal(await pressed(row.locator(".item")), "false");
  for (const name of ["Rename A name that is exactly forty characters!", "Delete A name that is exactly forty characters!"]) {
    const action = row.getByRole("button", { name });
    assert.equal(await action.isVisible(), true);
    assert.equal(await drawnOpacity(action), 1);
  }
  assert.ok(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), "no sideways scroll");
  assert.deepEqual(errors, []);
});
