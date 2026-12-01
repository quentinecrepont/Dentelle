import test from "node:test";
import assert from "node:assert/strict";
import {
  KEYS, RANGES, CHOICES, AFTERGLOW_STOPS, STARTING_POINTS, startingSettings,
  checkSettings, toCode, fromCode, differingKeys, sameSettings,
  closestStartingPoint, colorMode, freeColorsOf, withColorMode, withFreeColor, isStill,
} from "../playground/settings.js";

const blueHour = () => startingSettings("blue-hour");
const b64url = (text) => Buffer.from(text).toString("base64url");

test("keys and ranges", () => {
  assert.equal(KEYS.length, 38);
  assert.equal(KEYS[0], "threads");
  assert.equal(KEYS.at(-1), "grainSize");
  assert.ok(!KEYS.includes("attachment"), "gone in 0.7");
  assert.equal(Object.keys(RANGES).length, 31);
  assert.deepEqual(Object.keys(CHOICES), ["motion", "noiseType", "palette", "blur", "response"]);
  assert.deepEqual(RANGES.threads, { min: 1, max: 200, integer: true });
  assert.deepEqual(RANGES.blurRadius, { min: 0, max: 150 });
  assert.deepEqual(RANGES.curvature, { min: -1, max: 1 });
  assert.deepEqual(RANGES.ribbonLength, { min: 0.3, max: 3 });
  assert.deepEqual(RANGES.endFade, { min: 0, max: 1 });
  assert.deepEqual(RANGES.focusRange, { min: 0, max: 1 });
  assert.deepEqual(CHOICES.blur, ["none", "gaussian", "bokeh"]);
});

test("starting points", () => {
  assert.deepEqual(STARTING_POINTS.map((p) => p.id), ["blue-hour", "nacreous-cloud", "afterglow"]);
  assert.deepEqual(STARTING_POINTS[2].free, ["#ff5a1f", "#a9c4ff"]);
  const a = startingSettings("blue-hour");
  a.colorStops.push("#000000");
  a.threads = 1;
  assert.equal(startingSettings("blue-hour").colorStops.length, 2);
  assert.equal(startingSettings("blue-hour").threads, 56);
});

test("codes", () => {
  assert.equal(toCode(blueHour()), "s1.e30");
  const edited = {
    ...blueHour(), threads: 90, twist: 2, speed: -0.5, motion: "both", noiseType: "cellular",
    blur: "bokeh", glow: 1.5, background: "#102030", grain: 0.3,
    colorStops: ["#111111", "#222222", "#333333"],
  };
  for (const s of [...STARTING_POINTS.map((p) => startingSettings(p.id)), edited]) {
    assert.deepEqual(fromCode(toCode(s)), s);
  }
  assert.equal(fromCode("s1.!!"), null);
  assert.equal(fromCode("x"), null);
  assert.equal(fromCode("s1." + b64url('{"threads":"abc"}')), null);
});

test("a 0.5 or 0.6 code that holds attachment opens, without it", () => {
  // 0.6's README code for a fixed Blue Hour page: plain Blue Hour since 0.7.
  assert.equal("s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ", "s1." + b64url('{"attachment":"fixed"}'));
  for (const attachment of ["fixed", "scroll", "sticky", 1]) {
    assert.deepEqual(fromCode("s1." + b64url(JSON.stringify({ attachment }))), blueHour(), String(attachment));
    const settings = fromCode("s1." + b64url(JSON.stringify({ threads: 90, attachment })));
    assert.deepEqual(settings, { ...blueHour(), threads: 90 });
    assert.equal(toCode(settings), "s1." + b64url('{"threads":90}'));
  }
});

test("checkSettings clamps, rounds and normalizes", () => {
  assert.equal(checkSettings({ threads: 250.7 }).threads, 200);
  assert.equal(checkSettings({ threads: 90.6 }).threads, 91);
  assert.equal(checkSettings({ blades: 4.4 }).blades, 4);
  assert.equal(checkSettings({ background: " #ABC " }).background, "#aabbcc");
  assert.deepEqual(checkSettings({ colorStops: ["#FFF", "#000000", "#f00"] }).colorStops,
    ["#ffffff", "#000000", "#ff0000"]);
});

test("checkSettings clamps ribbonLength and fills the new defaults", () => {
  assert.equal(checkSettings({ ribbonLength: 9 }).ribbonLength, 3);
  const filled = checkSettings({ twist: 2 });
  assert.equal(filled.ribbonLength, 3);
  assert.equal(filled.endFade, 0.24);
  assert.equal(filled.focusRange, 0);
});

test("checkSettings refuses bad input", () => {
  const bad = [
    { colorStops: ["#fff"] },
    { colorStops: Array(7).fill("#fff") },
    { motion: "zzz" },
    { threads: "abc" }, { threads: "90" }, { threads: NaN },
    { threads: Infinity }, { background: "red" }, null, [], "s1.e30",
  ];
  for (const input of bad) assert.equal(checkSettings(input), null, JSON.stringify(input));
});

test("checkSettings ignores 0.5 and 0.6's attachment, whatever its value", () => {
  for (const attachment of ["fixed", "scroll", "sticky", "Fixed", 1, null]) {
    const settings = checkSettings({ attachment, twist: 2 });
    assert.deepEqual(settings, { ...blueHour(), twist: 2 }, String(attachment));
    assert.ok(!("attachment" in settings));
  }
});

test("checkSettings fills from Blue Hour and does not mutate", () => {
  assert.deepEqual(checkSettings({ foo: 1 }), blueHour());
  assert.deepEqual(checkSettings({ twist: 2 }), { ...blueHour(), twist: 2 });
  assert.deepEqual(Object.keys(checkSettings({})), [...KEYS]);
  const input = { threads: 250.7, colorStops: ["#FFF", "#000"] };
  const copy = structuredClone(input);
  checkSettings(input);
  assert.deepEqual(input, copy);
});

test("differing keys and closest starting point", () => {
  const afterglow = startingSettings("afterglow");
  assert.equal(closestStartingPoint({ ...afterglow, threads: 90 }), "afterglow");
  assert.deepEqual(differingKeys(blueHour(), { ...blueHour(), twist: 2 }), ["twist"]);
  assert.ok(sameSettings(blueHour(), blueHour()));
  assert.ok(!sameSettings(blueHour(), afterglow));
  // Equally far from blue-hour and nacreous-cloud: a copy of blue-hour with
  // one key moved to the nacreous value and one other key to a new value.
  const nacreous = startingSettings("nacreous-cloud");
  const keys = differingKeys(blueHour(), nacreous);
  const mixed = { ...blueHour() };
  const half = keys.slice(0, Math.floor(keys.length / 2));
  for (const k of half) mixed[k] = nacreous[k];
  const dB = differingKeys(mixed, blueHour()).length;
  const dN = differingKeys(mixed, nacreous).length;
  if (keys.length % 2 === 0 && dB === dN) {
    assert.equal(closestStartingPoint(mixed, "nacreous-cloud"), "nacreous-cloud");
    assert.equal(closestStartingPoint(mixed, "blue-hour"), "blue-hour");
    assert.equal(closestStartingPoint(mixed), "blue-hour");
  }
  // A guaranteed tie: a settings object with a distance of exactly n to two
  // presets is hard to build, so pin the rule with a crafted tie.
  const tie = { ...blueHour() };
  const only = differingKeys(blueHour(), nacreous);
  for (const k of only.slice(0, only.length / 2)) tie[k] = nacreous[k];
  assert.equal(only.length % 2, 0);
  assert.equal(closestStartingPoint(tie, "nacreous-cloud"), "nacreous-cloud");
  assert.equal(closestStartingPoint(tie), "blue-hour");
});

test("color logic", () => {
  assert.equal(colorMode(startingSettings("afterglow")), "afterglow");
  assert.equal(colorMode(blueHour()), "free");
  assert.deepEqual(freeColorsOf({ ...blueHour(), colorStops: ["#aaaaaa", "#bbbbbb", "#cccccc"] }, ["#111111", "#222222"]),
    ["#aaaaaa", "#cccccc"]);
  assert.deepEqual(freeColorsOf(startingSettings("afterglow"), ["#111111", "#222222"]), ["#111111", "#222222"]);
  const state = { settings: blueHour(), free: ["#111111", "#222222"] };
  const ag = withColorMode(state, "afterglow");
  assert.deepEqual(ag.settings.colorStops, [...AFTERGLOW_STOPS]);
  assert.deepEqual(withColorMode(ag, "free").settings.colorStops, ["#111111", "#222222"]);
  const three = { settings: { ...blueHour(), colorStops: ["#aaaaaa", "#bbbbbb", "#cccccc"] }, free: ["#aaaaaa", "#cccccc"] };
  assert.deepEqual(withFreeColor(three, 0, "#123456").settings.colorStops, ["#123456", "#cccccc"]);
  assert.deepEqual(three.settings.colorStops, ["#aaaaaa", "#bbbbbb", "#cccccc"]);
});

test("an edge color changed on Afterglow is remembered, and Afterglow stays", () => {
  const ag = withColorMode({ settings: blueHour(), free: ["#111111", "#222222"] }, "afterglow");
  const edited = withFreeColor(ag, 1, "#123456");
  assert.deepEqual(edited.settings.colorStops, [...AFTERGLOW_STOPS]);
  assert.deepEqual(edited.free, ["#111111", "#123456"]);
  assert.deepEqual(ag.free, ["#111111", "#222222"]);
  assert.deepEqual(withColorMode(edited, "free").settings.colorStops, ["#111111", "#123456"]);
});

test("isStill", () => {
  const still = { ...blueHour(), speed: 0, iridescence: 0, grain: 0 };
  assert.ok(isStill(still));
  assert.ok(!isStill({ ...still, speed: 0.1 }));
  assert.ok(!isStill({ ...still, iridescence: 0.1 }));
  assert.ok(!isStill({ ...still, grain: 0.1 }));
});
