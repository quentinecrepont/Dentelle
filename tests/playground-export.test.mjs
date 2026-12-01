import { test } from "node:test";
import assert from "node:assert/strict";
import { KEYS, startingSettings, toCode, STARTING_POINTS } from "../playground/settings.js";
import {
  BLOCKS, buildLink, parseLinkHash, parseImport, parseJsonSetting, readableJsonFile, IMPORT_MAX_BYTES, presetValue,
  htmlSnippet, npmSnippet, jsonText, fileName, claudeText,
} from "../playground/export.js";

const blueHour = startingSettings("blue-hour");

test("BLOCKS and buildLink", () => {
  assert.deepEqual(BLOCKS, ["header", "section", "footer", "page"]);
  assert.equal(buildLink("http://x", "s1.abc", "footer"), "http://x/dentelle#code=s1.abc&block=footer");
  assert.equal(buildLink("http://x", "s1.abc", "page"), "http://x/dentelle#code=s1.abc&block=page");
});

test("htmlSnippet", () => {
  assert.equal(
    htmlSnippet(blueHour, "header"),
    [
      '<script type="module" src="https://unpkg.com/dentelle@0.7"></script>',
      "",
      '<header data-dentelle="blue-hour" style="background-color: #121315">',
      "  <!-- Your content -->",
      "</header>",
    ].join("\n"),
  );
  const edited = { ...blueHour, threads: 90 };
  const html = htmlSnippet(edited, "footer");
  assert.ok(html.includes(`data-dentelle="${toCode(edited)}"`));
  assert.ok(html.includes("<footer ") && html.includes("</footer>"));
});

test("htmlSnippet on the whole page: the ribbon goes on <body>", () => {
  assert.equal(
    htmlSnippet(startingSettings("afterglow"), "page"),
    [
      '<script type="module" src="https://unpkg.com/dentelle@0.7"></script>',
      "",
      '<body data-dentelle="afterglow" style="background-color: #070a14">',
      "  <!-- Your content -->",
      "</body>",
    ].join("\n"),
  );
  // A starting point needs no code on the whole page: its ribbon is always fixed.
  assert.ok(htmlSnippet(blueHour, "page").includes('<body data-dentelle="blue-hour" style="background-color: #121315">'));
});

test("npmSnippet", () => {
  assert.equal(
    npmSnippet({ ...blueHour, threads: 90, twist: 1.4 }, "header"),
    [
      "// npm install dentelle",
      'import { createRibbon } from "dentelle";',
      "",
      'const target = document.querySelector("header");',
      "if (target) {",
      "  createRibbon({",
      "    target,",
      '    preset: "blue-hour",',
      "    threads: 90,",
      "    twist: 1.4,",
      "  });",
      "}",
    ].join("\n"),
  );
  const ag = npmSnippet(startingSettings("afterglow"), "section");
  assert.ok(ag.includes("    target,\n    preset: \"afterglow\",\n  });"));
  const free = npmSnippet({ ...blueHour, colorStops: ["#111111", "#222222"] }, "header");
  assert.ok(free.includes('    colorStops: ["#111111", "#222222"],'));
  const motion = npmSnippet({ ...blueHour, noiseType: "simplex" }, "header");
  assert.ok(motion.includes('    noiseType: "simplex",'));
});

test("npmSnippet on the whole page: document.body", () => {
  const snippet = (settings) => npmSnippet(settings, "page");
  assert.equal(
    snippet(blueHour),
    [
      "// npm install dentelle",
      'import { createRibbon } from "dentelle";',
      "",
      "createRibbon({",
      "  target: document.body,",
      '  preset: "blue-hour",',
      "});",
    ].join("\n"),
  );
  assert.equal(
    snippet({ ...startingSettings("afterglow"), threads: 90 }),
    [
      "// npm install dentelle",
      'import { createRibbon } from "dentelle";',
      "",
      "createRibbon({",
      "  target: document.body,",
      '  preset: "afterglow",',
      "  threads: 90,",
      "});",
    ].join("\n"),
  );
  assert.ok(!snippet(blueHour).includes("querySelector"));
  assert.ok(!snippet(blueHour).includes("if ("));
});

test("jsonText", () => {
  const text = jsonText(blueHour);
  assert.deepEqual(JSON.parse(text), blueHour);
  assert.deepEqual(Object.keys(JSON.parse(text)), [...KEYS]);
  assert.ok(!text.endsWith("\n"));
});

test("presetValue", () => {
  for (const { id } of STARTING_POINTS) assert.equal(presetValue(startingSettings(id)), id);
  const edited = { ...blueHour, threads: 90 };
  assert.equal(presetValue(edited), toCode(edited));
});

test("round trip", () => {
  const all = [
    ...STARTING_POINTS.map((p) => startingSettings(p.id)),
    { ...blueHour, threads: 90, twist: 1.4, colorStops: ["#111111", "#222222", "#333333"] },
  ];
  for (const s of all) {
    assert.deepEqual(parseImport(toCode(s)), s);
    assert.deepEqual(parseImport(buildLink("http://x", toCode(s), "footer")), s);
    assert.deepEqual(parseImport(buildLink("http://x", toCode(s), "page")), s);
    assert.deepEqual(parseImport(jsonText(s)), s);
  }
});

test("a 0.5 or 0.6 export that holds attachment opens, without it", () => {
  const afterglow = startingSettings("afterglow");
  // A settings file saved by 0.6, with the key last, at any value: even one 0.6 refused.
  for (const attachment of ["fixed", "scroll", "sticky"]) {
    const file = JSON.stringify({ ...afterglow, threads: 90, attachment }, null, 2);
    assert.deepEqual(parseImport(file), { ...afterglow, threads: 90 }, attachment);
    assert.deepEqual(parseJsonSetting(file), { ...afterglow, threads: 90 });
  }
  assert.deepEqual(parseImport('{"attachment": "sticky"}'), blueHour);
  assert.deepEqual(parseImport('{"preset": "afterglow", "attachment": "fixed"}'), afterglow);
  assert.equal(parseImport('{"attachment": "fixed", "threads": "abc"}'), null, "the rest is still checked");
  // 0.6's README code for a fixed Blue Hour page, alone and in a link.
  const code = "s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ";
  assert.deepEqual(parseImport(code), blueHour);
  assert.deepEqual(parseImport(buildLink("http://x", code, "page")), blueHour);
  assert.deepEqual(parseImport(JSON.stringify({ preset: code, threads: 90 })), { ...blueHour, threads: 90 });
  // What it exports again holds no trace of the old key.
  const opened = parseImport(code);
  assert.equal(toCode(opened), "s1.e30");
  assert.ok(!jsonText(opened).includes("attachment"));
  assert.equal(htmlSnippet(opened, "page").includes('<body data-dentelle="blue-hour"'), true);
});

test("parseImport refuses and trims", () => {
  assert.equal(parseImport("hello"), null);
  assert.equal(parseImport("{bad"), null);
  assert.equal(parseImport("https://x/dentelle#block=footer"), null);
  assert.equal(parseImport("s1.!!!"), null);
  assert.equal(parseImport(undefined), null);
  assert.deepEqual(parseImport('  {"twist": 2}  '), { ...blueHour, twist: 2 });
});

test("parseImport: a JSON preset is the base, as in createRibbon", () => {
  const afterglow = startingSettings("afterglow");
  // A starting point's name.
  assert.deepEqual(parseImport('{"preset": "afterglow", "threads": 90}'), { ...afterglow, threads: 90 });
  assert.deepEqual(parseImport('{"preset": "nacreous-cloud"}'), startingSettings("nacreous-cloud"));
  // A short code.
  const code = toCode({ ...afterglow, twist: 2 });
  assert.deepEqual(parseImport(JSON.stringify({ preset: code, threads: 90 })), { ...afterglow, twist: 2, threads: 90 });
  // The other keys go through the usual checks on top of it; null counts as missing.
  assert.deepEqual(
    parseImport('{"preset": "afterglow", "threads": 500, "background": "#ABC", "speed": null}'),
    { ...afterglow, threads: 200, background: "#aabbcc" },
  );
  assert.equal(parseImport('{"preset": "afterglow", "blur": "soft"}'), null);
  // An unknown name, a bad code or a preset that is not text: createRibbon throws, so the import fails.
  assert.equal(parseImport('{"preset": "dawn", "threads": 90}'), null);
  assert.equal(parseImport('{"preset": "Afterglow"}'), null);
  assert.equal(parseImport('{"preset": "s1.!!!"}'), null);
  assert.equal(parseImport('{"preset": 3}'), null);
  assert.equal(parseImport('{"preset": null}'), null);
  // Without a preset, the missing keys still come from Blue Hour.
  assert.deepEqual(parseImport('{"threads": 90}'), { ...blueHour, threads: 90 });
});

test("parseJsonSetting: a JSON object, with its preset as the base", () => {
  const afterglow = startingSettings("afterglow");
  assert.deepEqual(parseJsonSetting('{"twist": 2}'), { ...blueHour, twist: 2 });
  assert.deepEqual(parseJsonSetting('  {"twist": 2}\n'), { ...blueHour, twist: 2 });
  assert.deepEqual(parseJsonSetting('{"preset": "afterglow", "threads": 90}'), { ...afterglow, threads: 90 });
  assert.deepEqual(parseJsonSetting(jsonText(afterglow)), afterglow);
  // A file saved with a byte order mark still reads.
  assert.deepEqual(parseJsonSetting('﻿{"twist": 2}'), { ...blueHour, twist: 2 });
});

test("parseJsonSetting: JSON objects only, and never throws", () => {
  // A short code or a link is refused: files are JSON only.
  assert.equal(parseJsonSetting(toCode(blueHour)), null);
  assert.equal(parseJsonSetting("http://x/dentelle#code=s1.e30"), null);
  assert.equal(parseJsonSetting("[]"), null);
  assert.equal(parseJsonSetting("{bad"), null);
  assert.equal(parseJsonSetting(""), null);
  assert.equal(parseJsonSetting('{"motion": "zzz"}'), null);
  assert.equal(parseJsonSetting('{"preset": "dawn"}'), null);
  assert.equal(parseJsonSetting("null"), null);
  assert.equal(parseJsonSetting("42"), null);
  assert.equal(parseJsonSetting('"{}"'), null);
  assert.equal(parseJsonSetting(undefined), null);
  assert.equal(parseJsonSetting("\u0000\u0001�{"), null);
});

test("readableJsonFile: a .json name, not empty, at most 100 KB", () => {
  assert.equal(IMPORT_MAX_BYTES, 102400);
  assert.equal(readableJsonFile({ name: "a.json", size: 10 }), true);
  assert.equal(readableJsonFile({ name: "A.JSON", size: 102400 }), true);
  assert.equal(readableJsonFile({ name: "a.txt", size: 10 }), false);
  assert.equal(readableJsonFile({ name: "a.json.txt", size: 10 }), false);
  assert.equal(readableJsonFile({ name: "a.json", size: 0 }), false);
  assert.equal(readableJsonFile({ name: "a.json", size: 102401 }), false);
});

test("parseLinkHash", () => {
  assert.deepEqual(parseLinkHash("#code=s1.abc&block=footer"), { code: "s1.abc", block: "footer" });
  assert.deepEqual(parseLinkHash("#code=s1.abc&block=page"), { code: "s1.abc", block: "page" });
  assert.deepEqual(parseLinkHash("#code=s1.abc&block=body"), { code: "s1.abc", block: null });
  assert.deepEqual(parseLinkHash("#code=s1.abc&block=nav"), { code: "s1.abc", block: null });
  assert.deepEqual(parseLinkHash(""), { code: null, block: null });
});

test("fileName", () => {
  assert.equal(fileName("Blue Hour 2"), "blue-hour-2.json");
  assert.equal(fileName("Hero, warmer!"), "hero-warmer.json");
  assert.equal(fileName("Été"), "ete.json");
  assert.equal(fileName("夕焼け"), "dentelle-settings.json");
});

test("claudeText", () => {
  const origin = "https://quentinecrepont.com";
  const json = jsonText(blueHour);
  const link = buildLink(origin, toCode(blueHour), "section");
  const expected = [
    "Add a Dentelle ribbon of light behind a section of this site.",
    "",
    "1. Install it: npm install dentelle",
    "2. Save these settings as dentelle/blue-hour.json:",
    json,
    "3. Once the element exists, create the ribbon:",
    '   import { createRibbon } from "dentelle";',
    '   import settings from "./dentelle/blue-hour.json";',
    "   createRibbon({ target: <the element>, ...settings });",
    "   In TypeScript, write ...(settings as RibbonOptions), with",
    '   import type { RibbonOptions } from "dentelle": JSON strings are typed',
    "   as plain strings.",
    "4. Set the element's CSS background to #121315, so its text stays",
    "   readable before the ribbon draws.",
    "5. In a single-page app, call destroy() on the ribbon when the element",
    "   leaves the page.",
    "",
    "Keep the settings in that JSON file. To tune them again, open",
    `${link}, export, and replace the file.`,
    "",
    `API: ${origin}/dentelle/llms.txt`,
  ].join("\n");
  assert.equal(claudeText({ settings: blueHour, block: "section", name: "Blue Hour", origin }), expected);
  assert.ok(claudeText({ settings: blueHour, block: "header", name: "x", origin }).startsWith("Add a Dentelle ribbon of light behind this site's header."));
  assert.ok(claudeText({ settings: blueHour, block: "footer", name: "x", origin }).startsWith("Add a Dentelle ribbon of light behind this site's footer."));
  const page = claudeText({ settings: blueHour, block: "page", name: "x", origin });
  assert.ok(page.startsWith("Add a Dentelle ribbon of light behind this site's whole page."));
  assert.ok(!page.includes("attachment"));
  assert.ok(page.includes("createRibbon({ target: document.body, ...settings });"));
  assert.ok(page.includes(`4. Set <body>'s CSS background to ${blueHour.background}, so its text stays`));
  assert.ok(page.includes(`${buildLink(origin, toCode(blueHour), "page")}, export, and replace the file.`));
});
