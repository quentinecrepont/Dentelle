import assert from "node:assert/strict";
import test from "node:test";
import { ribbonPresets } from "../.test-dist/presets.js";
import {
  DEFAULT_SETTINGS,
  normalizeHexColor,
  RANGES,
  resolvePreset,
  resolveSettings,
} from "../.test-dist/settings.js";

const throwsType = (fn, text) =>
  assert.throws(fn, (error) => error instanceof TypeError && error.message.includes(text));

test("defaults are Blue Hour", () => {
  assert.deepEqual(DEFAULT_SETTINGS, ribbonPresets["blue-hour"]);
});

test("presets carry the demo values", () => {
  assert.equal(ribbonPresets["nacreous-cloud"].tilt, 35);
  assert.equal(ribbonPresets["nacreous-cloud"].iridescence, 0.85);
  assert.equal(ribbonPresets["nacreous-cloud"].motion, "both");
  assert.equal(ribbonPresets["nacreous-cloud"].noiseType, "simplex");
  assert.equal(ribbonPresets.afterglow.curvature, 0.25);
  assert.equal(ribbonPresets.afterglow.glow, 1.4);
  assert.equal(ribbonPresets.afterglow.aperture, 0);
  assert.equal(ribbonPresets["blue-hour"].threads, 56);
  for (const preset of Object.values(ribbonPresets)) assert.equal(preset.grain, 0);
});

test("length, end fade and sharp zone have their ranges", () => {
  assert.deepEqual(RANGES.ribbonLength, { min: 0.3, max: 3 });
  assert.deepEqual(RANGES.endFade, { min: 0, max: 1 });
  assert.deepEqual(RANGES.focusRange, { min: 0, max: 1 });
});

test("every preset keeps today's length, end fade and sharp zone", () => {
  for (const preset of Object.values(ribbonPresets)) {
    assert.equal(preset.ribbonLength, 3);
    assert.equal(preset.endFade, 0.24);
    assert.equal(preset.focusRange, 0);
  }
});

test("length and end fade come after curvature, the sharp zone after focus", () => {
  for (const settings of [ribbonPresets["blue-hour"], resolveSettings({}, DEFAULT_SETTINGS)]) {
    const keys = Object.keys(settings);
    const after = (key, count) => keys.slice(keys.indexOf(key) + 1, keys.indexOf(key) + 1 + count);
    assert.deepEqual(after("curvature", 2), ["ribbonLength", "endFade"]);
    assert.deepEqual(after("focus", 1), ["focusRange"]);
  }
});

test("color mix has its range, and every preset keeps today's colors", () => {
  assert.deepEqual(RANGES.colorMix, { min: 0, max: 1 });
  for (const preset of Object.values(ribbonPresets)) assert.equal(preset.colorMix, 0);
});

test("color mix comes right after iridescence", () => {
  for (const settings of [ribbonPresets["blue-hour"], resolveSettings({}, DEFAULT_SETTINGS)]) {
    const keys = Object.keys(settings);
    assert.equal(keys[keys.indexOf("iridescence") + 1], "colorMix");
  }
});

test("color mix is clamped like the other numbers", () => {
  assert.equal(resolveSettings({ colorMix: 2 }, DEFAULT_SETTINGS).colorMix, 1);
  assert.equal(resolveSettings({ colorMix: -1 }, DEFAULT_SETTINGS).colorMix, 0);
  assert.equal(resolveSettings({ colorMix: 0.5 }, DEFAULT_SETTINGS).colorMix, 0.5);
});

test("since 0.7, no preset holds attachment, and grain size comes last", () => {
  for (const preset of Object.values(ribbonPresets)) assert.ok(!("attachment" in preset));
  for (const settings of [ribbonPresets["blue-hour"], resolveSettings({}, DEFAULT_SETTINGS)]) {
    assert.equal(Object.keys(settings).at(-1), "grainSize");
  }
});

test("0.5 and 0.6's attachment is ignored, whatever its value", () => {
  for (const attachment of ["scroll", "fixed", "sticky", 1, null]) {
    const settings = resolveSettings({ attachment, threads: 90 }, DEFAULT_SETTINGS);
    assert.deepEqual(settings, { ...DEFAULT_SETTINGS, threads: 90 }, String(attachment));
    assert.ok(!("attachment" in settings));
  }
  // A base that still holds it, as a 0.6 settings object would, does not pass it on.
  assert.ok(!("attachment" in resolveSettings({}, { ...DEFAULT_SETTINGS, attachment: "fixed" })));
});

test("clamps numbers to their ranges", () => {
  const s = resolveSettings({ threads: 500, blurRadius: 400, tilt: -120 }, DEFAULT_SETTINGS);
  assert.equal(s.threads, 200);
  assert.equal(s.blurRadius, 150);
  assert.equal(s.tilt, -85);
});

test("rounds integer settings", () => {
  const s = resolveSettings({ threads: 12.6, blades: 4.4 }, DEFAULT_SETTINGS);
  assert.equal(s.threads, 13);
  assert.equal(s.blades, 4);
});

test("rejects numbers that are not finite", () => {
  throwsType(() => resolveSettings({ twist: NaN }, DEFAULT_SETTINGS), "twist");
  throwsType(() => resolveSettings({ ribbonLength: Infinity }, DEFAULT_SETTINGS), "ribbonLength");
  throwsType(() => resolveSettings({ focusRange: NaN }, DEFAULT_SETTINGS), "focusRange");
  throwsType(() => resolveSettings({ colorMix: NaN }, DEFAULT_SETTINGS), "colorMix");
});

test("rejects colors that are not hex", () => {
  throwsType(() => resolveSettings({ background: "transparent" }, DEFAULT_SETTINGS), "#rrggbb");
  throwsType(
    () => resolveSettings({ colorStops: ["rgb(0 0 0)", "#fff"] }, DEFAULT_SETTINGS),
    "#rrggbb",
  );
});

test("normalizes hex colors", () => {
  assert.equal(normalizeHexColor("background", "#ABC"), "#aabbcc");
});

test("rejects color stops outside 2 to 6", () => {
  throwsType(() => resolveSettings({ colorStops: ["#fff"] }, DEFAULT_SETTINGS), "colorStops");
  throwsType(
    () => resolveSettings({ colorStops: Array(7).fill("#fff") }, DEFAULT_SETTINGS),
    "colorStops",
  );
});

test("rejects unknown enum values", () => {
  throwsType(() => resolveSettings({ motion: "spin" }, DEFAULT_SETTINGS), "motion");
});

test("resolves presets without Object.hasOwn (Safari 15.0 to 15.3)", () => {
  const { hasOwn } = Object;
  delete Object.hasOwn;
  try {
    assert.equal(resolvePreset("afterglow"), ribbonPresets.afterglow);
    throwsType(() => resolvePreset("toString"), "blue-hour");
  } finally {
    Object.hasOwn = hasOwn;
  }
});

test("resolved settings are frozen", () => {
  const settings = resolveSettings({ twist: 2 }, DEFAULT_SETTINGS);
  assert.ok(Object.isFrozen(settings));
  assert.ok(Object.isFrozen(settings.colorStops));
});

test("resolves preset names and rejects unknown ones", () => {
  assert.equal(resolvePreset("afterglow"), ribbonPresets.afterglow);
  throwsType(() => resolvePreset("sunset"), "blue-hour");
  throwsType(() => resolvePreset("sunset"), "nacreous-cloud");
  throwsType(() => resolvePreset("sunset"), "afterglow");
});
