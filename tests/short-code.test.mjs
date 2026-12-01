import assert from "node:assert/strict";
import test from "node:test";
import { ribbonPresets } from "../.test-dist/presets.js";
import { DEFAULT_SETTINGS, resolveSettings } from "../.test-dist/settings.js";
import {
  decodeSettings,
  encodeSettings,
  isShortCode,
  S1_ADDED,
  S1_BASE,
  S1_SETTINGS,
} from "../.test-dist/shortCode.js";

test("s1 codes keep their meaning: the base they are read against never changes", () => {
  // Blue Hour's values when the s1 format shipped. A later tune of Blue Hour
  // must not change what existing codes mean: change the format to s2 instead.
  assert.deepEqual(S1_BASE, {
    threads: 56, lineWidth: 1.1, width: 0.2, amplitude: 0.2, noiseSize: 1.2,
    noiseDetail: 3, twist: 1.1, turbulence: 0.08, turbulenceSize: 1, curvature: 0,
    speed: 0.2, motion: "evolve", noiseType: "perlin",
    tilt: 0, turn: 0, roll: 0, distance: 1, height: 0.62,
    aperture: 0.15, focus: 0, blades: 2, bladeRotation: 0,
    palette: "custom", background: "#121315", colorStops: ["#86a6dc", "#ffffff"],
    iridescence: 0, intensity: 1, glow: 0.7, response: "punchy",
    blur: "none", blurRadius: 14, bokehBoost: 0.6, grain: 0, grainSize: 1.3,
  });
  assert.ok(Object.isFrozen(S1_BASE));
  assert.ok(Object.isFrozen(S1_BASE.colorStops));
});

test("the README's code is 90 threads on the s1 base", () => {
  assert.deepEqual(decodeSettings("s1.eyJ0aHJlYWRzIjo5MH0"), { threads: 90 });
  assert.equal(encodeSettings({ ...S1_BASE, threads: 90 }), "s1.eyJ0aHJlYWRzIjo5MH0");
  assert.equal(encodeSettings(S1_BASE), "s1.e30");
});

test("options added after s1 have frozen defaults, which keep the look of 0.1", () => {
  assert.deepEqual(S1_ADDED, { ribbonLength: 3, endFade: 0.24, focusRange: 0, colorMix: 0 });
  assert.ok(Object.isFrozen(S1_ADDED));
  assert.deepEqual(S1_SETTINGS, { ...S1_BASE, ...S1_ADDED });
  assert.ok(Object.isFrozen(S1_SETTINGS));
});

test("a code made by 0.1 reads the added options at their defaults", () => {
  const code = "s1.eyJ0aHJlYWRzIjo5MH0";
  assert.deepEqual(decodeSettings(code), { threads: 90 });
  assert.deepEqual(resolveSettings(decodeSettings(code), S1_SETTINGS), { ...S1_SETTINGS, threads: 90 });
  assert.equal(resolveSettings(decodeSettings(code), S1_SETTINGS).colorMix, 0);
});

test("a code made by 0.2 reads the same, with color mix at its default", () => {
  const code = "s1.eyJyaWJib25MZW5ndGgiOjEuMiwiZW5kRmFkZSI6MCwiZm9jdXNSYW5nZSI6MX0";
  assert.deepEqual(decodeSettings(code), { ribbonLength: 1.2, endFade: 0, focusRange: 1 });
  const settings = resolveSettings(decodeSettings(code), S1_SETTINGS);
  assert.deepEqual(settings, { ...S1_SETTINGS, ribbonLength: 1.2, endFade: 0, focusRange: 1 });
  assert.equal(settings.colorMix, 0);
  assert.equal(encodeSettings(settings), code);
});

test("a code made by 0.3 or 0.4 reads the same", () => {
  const code = "s1.eyJjb2xvck1peCI6MC41fQ";
  assert.deepEqual(decodeSettings(code), { colorMix: 0.5 });
  const settings = resolveSettings(decodeSettings(code), S1_SETTINGS);
  assert.deepEqual(settings, { ...S1_SETTINGS, colorMix: 0.5 });
  assert.equal(encodeSettings(settings), code);
});

test("a code made by 0.5 or 0.6 that holds attachment still decodes, to the same ribbon without it", () => {
  const b64url = (text) => Buffer.from(text).toString("base64url");
  // 0.6's README code for a fixed Blue Hour page: plain Blue Hour since 0.7.
  const fixed = "s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ";
  assert.equal(fixed, "s1." + b64url('{"attachment":"fixed"}'));
  assert.deepEqual(decodeSettings(fixed), { attachment: "fixed" });
  const settings = resolveSettings(decodeSettings(fixed), S1_SETTINGS);
  assert.deepEqual(settings, ribbonPresets["blue-hour"]);
  assert.ok(!("attachment" in settings));
  assert.equal(encodeSettings(settings), "s1.e30");
  // With other settings, those still apply; any value of the old key is ignored.
  for (const attachment of ["fixed", "scroll", "sticky"]) {
    const code = "s1." + b64url(JSON.stringify({ threads: 90, attachment }));
    const read = resolveSettings(decodeSettings(code), S1_SETTINGS);
    assert.deepEqual(read, { ...ribbonPresets["blue-hour"], threads: 90 }, attachment);
    assert.equal(encodeSettings(read), "s1.eyJ0aHJlYWRzIjo5MH0");
  }
});

test("an option at its default never lands in a code", () => {
  assert.equal(encodeSettings(ribbonPresets["blue-hour"]), "s1.e30");
  assert.deepEqual(decodeSettings(encodeSettings({ ...ribbonPresets["blue-hour"], ribbonLength: 1.2 })), { ribbonLength: 1.2 });
  assert.deepEqual(
    decodeSettings(encodeSettings({ ...ribbonPresets["blue-hour"], endFade: 0, focusRange: 1 })),
    { endFade: 0, focusRange: 1 },
  );
  assert.deepEqual(decodeSettings(encodeSettings({ ...ribbonPresets["blue-hour"], colorMix: 0.5 })), { colorMix: 0.5 });
});

test("round-trips every preset", () => {
  for (const p of Object.values(ribbonPresets)) {
    const code = encodeSettings(p);
    assert.ok(isShortCode(code));
    assert.deepEqual(resolveSettings(decodeSettings(code), S1_SETTINGS), p);
  }
  const shorter = { ...ribbonPresets.afterglow, ribbonLength: 0.6, endFade: 1, focusRange: 0.5, colorMix: 0.5 };
  assert.deepEqual(resolveSettings(decodeSettings(encodeSettings(shorter)), S1_SETTINGS), shorter);
});

test("encodes the defaults as an empty diff", () => {
  assert.equal(encodeSettings(DEFAULT_SETTINGS), "s1.e30");
});

test("rejects broken codes", () => {
  for (const code of ["s2.e30", "s1.@@", "s1.bm90IGpzb24"]) {
    assert.throws(() => decodeSettings(code), (e) => e instanceof TypeError && e.message.includes("invalid code"));
  }
});

test("codes are URL and attribute safe", () => {
  assert.match(encodeSettings(ribbonPresets.afterglow), /^s1\.[A-Za-z0-9_-]+$/);
});
