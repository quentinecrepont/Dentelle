// Visual checks on a real WebGL2 engine: headless Chrome with SwiftShader.
// They guard against artifacts the prototype went through: stripes in the
// halo, starbursts when the ribbon turns, patterned grain, stretched wide blocks.
// One more loads dist/auto.js alone from a script tag, as a CDN serves it, and
// one puts a ribbon on a whole page, scrolling away and fixed.
//
// Run: CHROME_PATH=/path/to/chrome npm run test:visual
// Each check prints one PASS or FAIL line with what it measured, and saves its
// renders as PNG files in tests/visual/out/. The exit code is 1 if any fails.
// An argument runs only the checks whose name contains it, e.g. `halo`.
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeSettings, ribbonPresets } from "../../dist/index.js";
import { startServer } from "./server.mjs";

const OUT = fileURLToPath(new URL("./out/", import.meta.url));
/** The ribbon plays this long before it is paused and read. */
const PLAY_MS = 2000;
/** SwiftShader is slow: a frame of a large block can take seconds. */
const PAGE_TIMEOUT_MS = 120_000;
/**
 * Blue Hour's grain at one-pixel cells: each pixel is its own draw, so a
 * one-pixel offset tests the random draw itself (the hash). Larger cells blend
 * neighbouring pixels on purpose, by design and not as a pattern.
 */
const HASH_GRAIN = { grain: 1, grainSize: 1 };
/**
 * Blue Hour's grain at its own 1.3 px cells. Each pixel blends the two cells
 * around it on each axis, so pixels less than two cells (2.6 px) apart share
 * cells: r = 0.37 at one pixel, as a pattern-free lattice gives and as the
 * prototype does. It is tested at 3 px, where no cell is shared.
 */
const PRESET_GRAIN = { grain: 1 };
/** A dark 200 × 100 area in the top left corner of a 1280 × 720 block, far from the ribbon. */
const DARK_AREA = { x: 40, y: 40, width: 200, height: 100 };

/** Luminance in levels (0 to 255): Rec. 709 weights on the 8-bit display values. */
const luminanceOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function luminanceOfHex(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return luminanceOf(r, g, b);
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function standardDeviation(values) {
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Luminance correlation between the pixels of DARK_AREA and the pixels
 * `dx`, `dy` further on, both within the area. Also returns the area's mean.
 */
function areaCorrelation({ width, luminance }, dx, dy) {
  const at = (x, y) => luminance[(DARK_AREA.y + y) * width + DARK_AREA.x + x];
  const all = [], near = [], far = [];
  for (let y = 0; y < DARK_AREA.height; y++) {
    for (let x = 0; x < DARK_AREA.width; x++) {
      all.push(at(x, y));
      if (x + dx < DARK_AREA.width && y + dy < DARK_AREA.height) {
        near.push(at(x, y));
        far.push(at(x + dx, y + dy));
      }
    }
  }
  return { r: correlation(near, far), mean: mean(all) };
}

/** Pearson correlation of two series of the same length. */
function correlation(a, b) {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}

const chromePath = process.env.CHROME_PATH;
if (!chromePath) {
  console.error("CHROME_PATH must point to a Chrome or Chromium executable.");
  process.exit(1);
}

await mkdir(OUT, { recursive: true });
const { server, port } = await startServer();
const browser = await chromium.launch({
  executablePath: chromePath,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

/**
 * Opens the harness on a `width` × `height` block with a preset and overrides,
 * at high quality (auto quality would step down mid-check on SwiftShader),
 * lets it play, pauses it, and reads the block's pixels. Saves `name`.png.
 * Returns the pixels as luminance, and every problem found on the way:
 * console errors, CSS fallback, a canvas that does not match the block.
 */
async function render(name, { preset, overrides = {}, width = 1280, height = 720 }) {
  const settings = encodeSettings({ ...ribbonPresets[preset], ...overrides });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(PAGE_TIMEOUT_MS);
  const problems = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console error: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  try {
    const query = new URLSearchParams({ w: String(width), h: String(height), quality: "high", settings });
    const response = await page.goto(`http://127.0.0.1:${port}/tests/visual/harness.html?${query}`);
    if (!response?.ok()) throw new Error(`harness.html answered ${response?.status()}`);
    const created = await page.waitForFunction(() => (window.ribbon ? "created" : window.ribbonError));
    const outcome = await created.jsonValue();
    if (outcome !== "created") throw new Error(`the harness could not create the ribbon: ${outcome}`);
    await page.waitForTimeout(PLAY_MS);
    const shot = await page.evaluate(() => {
      const { ribbon } = window;
      ribbon.pause();
      const metrics = ribbon.getMetrics();
      const canvas = ribbon.target.querySelector(":scope > canvas");
      if (!canvas) return { metrics };
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let binary = "";
      for (let i = 0; i < data.length; i += 0x8000) {
        binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
      }
      return {
        metrics,
        width: canvas.width,
        height: canvas.height,
        rgba: btoa(binary),
        png: canvas.toDataURL("image/png"),
      };
    });
    if (shot.metrics.renderer !== "webgl2") problems.push(`renderer is ${shot.metrics.renderer}, not webgl2`);
    if (!shot.png) throw new Error(`${problems.join("; ") || "no canvas in the block"}`);
    if (shot.width !== width || shot.height !== height) {
      problems.push(`canvas is ${shot.width}×${shot.height} on a ${width}×${height} block`);
    }
    await writeFile(join(OUT, `${name}.png`), Buffer.from(shot.png.split(",")[1], "base64"));
    const rgba = Buffer.from(shot.rgba, "base64");
    const luminance = new Float64Array(shot.width * shot.height);
    for (let i = 0; i < luminance.length; i++) {
      luminance[i] = luminanceOf(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    }
    return { width: shot.width, height: shot.height, luminance, problems };
  } finally {
    await page.close();
  }
}

/**
 * What the visitor sees: a screenshot of the page's viewport, decoded by the
 * page itself, as luminance. Saves `name`.png.
 */
async function viewportShot(page, name) {
  const png = await page.screenshot();
  await writeFile(join(OUT, `${name}.png`), png);
  const shot = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let binary = "";
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return { width: canvas.width, height: canvas.height, rgba: btoa(binary) };
  }, png.toString("base64"));
  const rgba = Buffer.from(shot.rgba, "base64");
  const at = (x, y) => luminanceOf(...rgba.subarray((y * shot.width + x) * 4, (y * shot.width + x) * 4 + 3));
  return { width: shot.width, height: shot.height, at };
}

/** A check's detail line, followed by the problems its renders met, if any. */
const describe = (detail, problems) => (problems.length ? `${detail}; ${problems.join("; ")}` : detail);

/** Number of pixels whose luminance is above `level`. */
const countAbove = (shot, level) => shot.luminance.reduce((n, value) => n + (value > level ? 1 : 0), 0);

const checks = [
  ["every preset renders without errors", async () => {
    // 800 × 450: the size of the prototype captures they are compared with.
    // Being 2 levels from the background does not prove a ribbon: a blank
    // canvas reads as black, 18.9 levels from Blue Hour's background and 10.1
    // from Afterglow's. A blank or background-only canvas is uniform (standard
    // deviation 0); the presets measured 40.4 (Blue Hour), 9.2 (Nacreous Cloud)
    // and 47.1 (Afterglow) levels.
    const MIN_SPREAD = 4;
    const parts = [];
    let pass = true;
    for (const [preset, settings] of Object.entries(ribbonPresets)) {
      const shot = await render(preset, { preset, width: 800, height: 450 });
      const average = mean(shot.luminance);
      const spread = standardDeviation(shot.luminance);
      const background = luminanceOfHex(settings.background);
      const ok = shot.problems.length === 0 && Math.abs(average - background) >= 2 && spread >= MIN_SPREAD;
      pass &&= ok;
      parts.push(describe(
        `${preset} mean ${average.toFixed(1)} vs background ${background.toFixed(1)}`
          + ` (${Math.abs(average - background).toFixed(1)} levels apart), spread ${spread.toFixed(1)}`,
        shot.problems,
      ));
    }
    return {
      pass,
      detail: `${parts.join(", ")}; need 2 levels apart, a spread (standard deviation) of at least ${MIN_SPREAD} levels and no error`,
    };
  }],

  ["no stripes in the halo", async () => {
    const shot = await render("halo", {
      preset: "afterglow",
      overrides: { threads: 1, curvature: 1, glow: 2, turbulence: 0 },
    });
    const { width, luminance, problems } = shot;
    const at = (x, y) => luminance[y * width + x];
    const NEAR = 10, FAR = 160; // the profile: from 160 to 10 px above the brightest row
    const WINDOW = 7; // 15 px sliding mean: 7 on each side
    const ripples = [];
    for (let x = Math.round(0.4 * width); x < Math.round(0.8 * width); x++) {
      let peak = 0;
      for (let y = 1; y < shot.height; y++) if (at(x, y) > at(x, peak)) peak = y;
      if (peak - FAR - WINDOW < 0) {
        throw new Error(`column ${x}: the brightest row (${peak}) leaves no room for the profile above it`);
      }
      // The sliding mean is taken on the column, so the ends of the profile
      // get a full 15 px window too.
      let squares = 0;
      for (let distance = NEAR; distance <= FAR; distance++) {
        const y = peak - distance;
        let local = 0;
        for (let k = -WINDOW; k <= WINDOW; k++) local += at(x, y + k);
        squares += (at(x, y) - local / (2 * WINDOW + 1)) ** 2;
      }
      ripples.push(Math.sqrt(squares / (FAR - NEAR + 1)));
    }
    const value = median(ripples);
    return {
      pass: problems.length === 0 && value < 0.5,
      detail: describe(`median ripple ${value.toFixed(3)} level over ${ripples.length} columns (limit < 0.5)`, problems),
    };
  }],

  ["no starburst when turned", async () => {
    const overrides = { threads: 1, width: 0.02, aperture: 0.15 };
    const flat = await render("starburst-turn-0", { preset: "blue-hour", overrides: { ...overrides, turn: 0 } });
    const turned = await render("starburst-turn-75", { preset: "blue-hour", overrides: { ...overrides, turn: 75 } });
    const atZero = countAbove(flat, 245);
    const atTurn = countAbove(turned, 245);
    // The sharp line at turn 0 already has about 2,100 to 2,500 such pixels.
    // Against 1.5 × that + 50, an early prototype with the historical
    // starburst passed (3,262 at turn 75, limit 3,863). Against 0.5 × that + 50
    // it fails (limit 1,321), and the port passes (about 1).
    const limit = 0.5 * atZero + 50;
    // Both renders must hold a ribbon, or a blank canvas (0 ≤ 50) or a ribbon
    // that vanishes when turned would pass. The sharp line at turn 0 measured
    // 2,076 to 2,135 pixels above 245. The turned ribbon is blurred, so it is
    // counted above the background + 10 levels: 83,361 measured. A blank or
    // background-only canvas has 0 of either.
    const MIN_LINE = 1000;
    const MIN_TURNED = 20_000;
    const turnedRibbon = countAbove(turned, luminanceOfHex(ribbonPresets["blue-hour"].background) + 10);
    const problems = [...flat.problems, ...turned.problems];
    return {
      pass: problems.length === 0 && atZero > MIN_LINE && turnedRibbon >= MIN_TURNED && atTurn <= limit,
      detail: describe(
        `${atTurn} pixels above 245 at turn 75 vs ${atZero} at turn 0 (limit ${limit}; line floor > ${MIN_LINE});`
          + ` turned ribbon ${turnedRibbon} pixels above background + 10 (floor ≥ ${MIN_TURNED})`,
        problems,
      ),
    };
  }],

  ["grain without pattern", async () => {
    // Two measurements: the hash at one-pixel cells, one pixel apart, and the
    // preset's own grain, 3 px apart. Both must have |r| < 0.1 both ways.
    const measures = [
      ["grain-size-1", HASH_GRAIN, 1],
      ["grain-size-1.3", PRESET_GRAIN, 3],
    ];
    const background = luminanceOfHex(ribbonPresets["blue-hour"].background);
    const parts = [];
    const problems = [];
    let pass = true;
    for (const [name, overrides, offset] of measures) {
      const shot = await render(name, { preset: "blue-hour", overrides });
      const horizontal = areaCorrelation(shot, offset, 0);
      const vertical = areaCorrelation(shot, 0, offset);
      pass &&= Math.abs(horizontal.r) < 0.1 && Math.abs(vertical.r) < 0.1;
      problems.push(...shot.problems);
      const size = overrides.grainSize ?? ribbonPresets["blue-hour"].grainSize;
      parts.push(
        `${size} px cells at ${offset} px: r = ${horizontal.r.toFixed(3)} horizontal, ${vertical.r.toFixed(3)} vertical`
          + ` (area mean ${horizontal.mean.toFixed(1)})`,
      );
    }
    return {
      pass: pass && problems.length === 0,
      detail: describe(`${parts.join("; ")}; limit |r| < 0.1, background ${background.toFixed(1)}`, problems),
    };
  }],

  ["dist/auto.js works alone from a script tag", async () => {
    // The page holds one script tag and two data-dentelle blocks. Every request
    // other than the page and dist/auto.js answers 404, as a CDN would for a
    // chunk next to auto.js: a bundle that imports anything breaks here.
    const ALLOWED = new Set(["/tests/visual/auto.html", "/dist/auto.js"]);
    const BACKGROUND_TOLERANCE = 3;
    const MIN_SPREAD = 4;
    const page = await browser.newPage({ viewport: { width: 800, height: 800 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(PAGE_TIMEOUT_MS);
    const problems = [];
    const warnings = [];
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`console error: ${message.text()}`);
      if (message.type() === "warning") warnings.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
    await page.route("**/*", (route) => {
      const { pathname } = new URL(route.request().url());
      if (ALLOWED.has(pathname)) return route.continue();
      problems.push(`requested ${pathname}`);
      return route.fulfill({ status: 404 });
    });
    try {
      await page.goto(`http://127.0.0.1:${port}/tests/visual/auto.html`);
      // A block of this size draws in about a second on SwiftShader.
      await page.waitForFunction(() => document.querySelector("#empty > canvas")?.width > 0, null, { timeout: 30_000 })
        .catch(() => {
          throw new Error(`no ribbon in the empty block after 30 s; ${problems.join("; ") || "no error reported"}`);
        });
      await page.waitForTimeout(PLAY_MS / 2);
      const shot = await page.evaluate(() => {
        const empty = document.getElementById("empty");
        const invalid = document.getElementById("invalid");
        const canvas = empty.querySelector(":scope > canvas");
        const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
        const luminance = [];
        for (let i = 0; i < data.length; i += 4) luminance.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
        return {
          ready: empty.dataset.dentelleReady,
          corner: Array.from(data.subarray(0, 3)),
          luminance,
          invalidCanvas: invalid.querySelector("canvas") !== null,
          invalidReady: invalid.dataset.dentelleReady ?? null,
        };
      });
      const blueHour = [1, 3, 5].map((i) => parseInt(ribbonPresets["blue-hour"].background.slice(i, i + 2), 16));
      const offBackground = Math.max(...shot.corner.map((value, i) => Math.abs(value - blueHour[i])));
      const spread = standardDeviation(shot.luminance);
      const warned = warnings.filter((text) => text.startsWith("dentelle:") && text.includes("sunset"));
      if (shot.ready !== "true") problems.push(`the empty block is not marked ready (${shot.ready})`);
      if (offBackground > BACKGROUND_TOLERANCE) problems.push(`corner ${shot.corner} is not Blue Hour's background ${blueHour}`);
      if (spread < MIN_SPREAD) problems.push(`no ribbon drawn: spread ${spread.toFixed(1)}`);
      if (warned.length !== 1) problems.push(`${warned.length} dentelle warning(s) about "sunset", expected 1`);
      if (shot.invalidCanvas || shot.invalidReady !== null) problems.push("the invalid block got a ribbon");
      return {
        pass: problems.length === 0,
        detail: describe(
          `empty data-dentelle: Blue Hour (corner ${shot.corner.join(",")}, ${offBackground} levels off its background,`
            + ` limit ${BACKGROUND_TOLERANCE}), ribbon spread ${spread.toFixed(1)} (floor ${MIN_SPREAD});`
            + ` data-dentelle="sunset": ${warned.length} warning, skipped; requests other than the page and auto.js: none`,
          problems,
        ),
      };
    } finally {
      await page.close();
    }
  }],

  ["a ribbon on the whole page scrolls away, or stays fixed", async () => {
    // A 640 × 400 window on page.html: three screens long, a white card at
    // 40, 40 (120 × 80) on Blue Hour's background. In both modes the layer
    // fills the window, under the card and over the page's background. After
    // scrolling 1.5 screens, "scroll" has left with the first screen (the
    // window shows the plain background, and the ribbon is paused) and
    // "fixed" is still there. Spreads as in the presets check: a ribbon
    // measures tens of levels, a plain background 0.
    const WIDTH = 640;
    const HEIGHT = 400;
    const CARD = { x: 40, y: 40, width: 120, height: 80 };
    const MIN_SPREAD = 4;
    const MAX_PLAIN_SPREAD = 1;
    const MIN_CARD = 250;
    const parts = [];
    const problems = [];
    for (const attachment of ["scroll", "fixed"]) {
      const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
      page.setDefaultTimeout(PAGE_TIMEOUT_MS);
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`${attachment}: console error: ${message.text()}`);
      });
      page.on("pageerror", (error) => problems.push(`${attachment}: page error: ${error.message}`));
      const layout = () => page.evaluate(() => {
        const layer = document.body.firstElementChild;
        const { top, left, width, height } = layer.getBoundingClientRect();
        const metrics = window.ribbon?.getMetrics();
        return {
          error: window.ribbonError ?? null,
          canvas: layer.querySelector(":scope > canvas") !== null,
          top, left, width, height,
          viewWidth: document.documentElement.clientWidth,
          innerHeight,
          scrollY,
          fps: metrics?.fps,
          renderer: metrics?.renderer,
        };
      });
      /** Spread of the window's luminance, without the card and the scrollbar. */
      const spreadOf = (shot, viewWidth) => {
        const values = [];
        for (let y = 0; y < shot.height; y++) {
          for (let x = 0; x < viewWidth; x++) {
            const onCard = x >= CARD.x && x < CARD.x + CARD.width && y >= CARD.y && y < CARD.y + CARD.height;
            if (!onCard) values.push(shot.at(x, y));
          }
        }
        return standardDeviation(values);
      };
      try {
        const response = await page.goto(`http://127.0.0.1:${port}/tests/visual/page.html?attachment=${attachment}`);
        if (!response?.ok()) throw new Error(`page.html answered ${response?.status()}`);
        await page.waitForFunction(
          () => window.ribbonError || document.body.firstElementChild?.querySelector(":scope > canvas")?.width > 0,
          null,
          { timeout: 60_000 },
        );
        await page.waitForTimeout(PLAY_MS / 2);
        const top = await layout();
        if (top.error) throw new Error(`the page could not create the ribbon: ${top.error}`);
        if (top.renderer !== "webgl2") problems.push(`${attachment}: renderer is ${top.renderer}`);
        if (!top.canvas) problems.push(`${attachment}: no canvas in the first child of <body>`);
        if (top.top !== 0 || top.left !== 0 || top.width !== top.viewWidth || top.height !== top.innerHeight) {
          problems.push(`${attachment}: layer at ${top.left}, ${top.top}, ${top.width} × ${top.height} in a ${top.viewWidth} × ${top.innerHeight} window`);
        }
        const first = await viewportShot(page, `page-${attachment}-top`);
        const card = first.at(CARD.x + CARD.width / 2, CARD.y + CARD.height / 2);
        const ribbon = spreadOf(first, top.viewWidth);
        if (card < MIN_CARD) problems.push(`${attachment}: the card reads ${card.toFixed(1)}, the ribbon covers it`);
        if (ribbon < MIN_SPREAD) problems.push(`${attachment}: no ribbon in the window (spread ${ribbon.toFixed(1)})`);

        await page.evaluate(() => window.scrollTo(0, 1.5 * innerHeight));
        await page.waitForTimeout(PLAY_MS / 2);
        const down = await layout();
        const second = await viewportShot(page, `page-${attachment}-scrolled`);
        const after = spreadOf(second, down.viewWidth);
        if (attachment === "scroll") {
          if (down.top !== -down.scrollY) problems.push(`scroll: layer top ${down.top} after scrolling ${down.scrollY} px`);
          if (after > MAX_PLAIN_SPREAD) problems.push(`scroll: the ribbon is still in the window (spread ${after.toFixed(1)})`);
          if (down.fps !== 0) problems.push(`scroll: still drawing out of view (${down.fps.toFixed(1)} frames/s)`);
        } else {
          if (down.top !== 0) problems.push(`fixed: layer top ${down.top} after scrolling ${down.scrollY} px`);
          if (after < MIN_SPREAD) problems.push(`fixed: no ribbon in the window after scrolling (spread ${after.toFixed(1)})`);
        }

        const restored = await page.evaluate(() => {
          window.ribbon.destroy();
          return { first: document.body.firstElementChild.tagName, isolation: document.body.style.isolation };
        });
        if (restored.first !== "MAIN" || restored.isolation !== "") {
          problems.push(`${attachment}: after destroy(), <body> starts with ${restored.first}, isolation "${restored.isolation}"`);
        }
        parts.push(
          `${attachment}: card ${card.toFixed(0)}, ribbon spread ${ribbon.toFixed(1)} at the top;`
            + ` after ${down.scrollY} px, layer top ${down.top}, spread ${after.toFixed(1)}, ${down.fps.toFixed(1)} frames/s`,
        );
      } finally {
        await page.close();
      }
    }
    return {
      pass: problems.length === 0,
      detail: describe(
        `${parts.join("; ")}; need a card ≥ ${MIN_CARD}, a ribbon spread ≥ ${MIN_SPREAD},`
          + ` a plain window ≤ ${MAX_PLAIN_SPREAD} and 0 frames/s once "scroll" has left`,
        problems,
      ),
    };
  }],

  ["wide blocks are not stretched", async () => {
    // Blue Hour with its own grain on a wide band and on a 16:9 block, to compare by eye.
    const wide = await render("wide-1200x400", { preset: "blue-hour", overrides: PRESET_GRAIN, width: 1200, height: 400 });
    const hero = await render("wide-1200x675", { preset: "blue-hour", overrides: PRESET_GRAIN, width: 1200, height: 675 });
    const problems = [...wide.problems, ...hero.problems];
    return {
      pass: problems.length === 0,
      detail: describe("1200×400 and 1200×675 rendered; compare the two PNGs by eye", problems),
    };
  }],
];

const only = process.argv[2];
const selected = only ? checks.filter(([name]) => name.includes(only)) : checks;
let failures = 0;
try {
  for (const [name, run] of selected) {
    let result;
    try {
      result = await run();
    } catch (error) {
      // Playwright appends a call log after the first line.
      result = { pass: false, detail: error.message.split("\n")[0] };
    }
    if (!result.pass) failures++;
    console.log(`${result.pass ? "PASS" : "FAIL"} ${name}: ${result.detail}`);
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`${selected.length - failures} passed, ${failures} failed. PNGs in ${OUT}`);
process.exitCode = failures ? 1 : 0;
