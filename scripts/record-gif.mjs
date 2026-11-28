// Records docs/blue-hour.gif: Blue Hour at 960 × 540, 72 frames at 24 frames/s.
//
// Run: CHROME_PATH=/path/to/chrome node scripts/record-gif.mjs
// Needs dist/ (npm run build). Software rendering is far slower than real time,
// so the page runs on a virtual clock: requestAnimationFrame and
// performance.now are replaced before the library loads, and each captured
// frame advances the clock by exactly 1000 / 24 ms. The library is untouched.
import { chromium } from "playwright-core";
import gifenc from "gifenc"; // CommonJS: no named exports under Node
const { GIFEncoder, applyPalette, quantize } = gifenc;
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { startServer } from "../tests/visual/server.mjs";

const WIDTH = 960;
const HEIGHT = 540;
const FRAMES = 72;
const FPS = 24;
/** Colors per frame: 256 made a 3.3 MB file, 128 a 3.1 MB one; 96 keeps the file under 3 MB. */
const COLORS = 96;
const OUTPUT = fileURLToPath(new URL("../docs/blue-hour.gif", import.meta.url));

const chromePath = process.env.CHROME_PATH;
if (!chromePath) {
  console.error("Set CHROME_PATH to a Chrome or Chromium executable.");
  process.exit(1);
}

const { server, port } = await startServer();
const browser = await chromium.launch({
  executablePath: chromePath,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(120_000);
  await page.addInitScript(() => {
    let now = 0;
    let queue = [];
    let nextId = 1;
    window.requestAnimationFrame = (callback) => {
      queue.push({ id: nextId, callback });
      return nextId++;
    };
    window.cancelAnimationFrame = (id) => {
      queue = queue.filter((entry) => entry.id !== id);
    };
    performance.now = () => now;
    /** Moves the clock forward and runs the frame callbacks that were waiting. */
    window.__advance = (milliseconds) => {
      now += milliseconds;
      const due = queue;
      queue = [];
      for (const { callback } of due) callback(now);
    };
  });
  const query = new URLSearchParams({ w: String(WIDTH), h: String(HEIGHT), settings: "blue-hour", quality: "high" });
  await page.goto(`http://127.0.0.1:${port}/tests/visual/harness.html?${query}`);
  const created = await page.waitForFunction(() => (window.ribbon ? "created" : window.ribbonError));
  const outcome = await created.jsonValue();
  if (outcome !== "created") throw new Error(`the harness could not create the ribbon: ${outcome}`);

  const gif = GIFEncoder();
  const frameMs = 1000 / FPS;
  for (let index = 0; index < FRAMES; index++) {
    const shot = await page.evaluate((step) => {
      window.__advance(step);
      const { ribbon } = window;
      if (ribbon.getMetrics().renderer !== "webgl2") return null;
      const canvas = ribbon.target.querySelector(":scope > canvas");
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let binary = "";
      for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
      return { width: canvas.width, height: canvas.height, rgba: btoa(binary) };
    }, frameMs);
    if (!shot) throw new Error("the ribbon is not rendering with WebGL2");
    if (shot.width !== WIDTH || shot.height !== HEIGHT) throw new Error(`canvas is ${shot.width}×${shot.height}`);
    const rgba = new Uint8Array(Buffer.from(shot.rgba, "base64"));
    const palette = quantize(rgba, COLORS);
    // GIF delays are in hundredths of a second: 24 frames/s becomes 4 (25 frames/s).
    gif.writeFrame(applyPalette(rgba, palette), WIDTH, HEIGHT, { palette, delay: Math.round(frameMs / 10) * 10 });
    process.stdout.write(`\rframe ${index + 1}/${FRAMES}`);
  }
  gif.finish();
  await mkdir(fileURLToPath(new URL("../docs/", import.meta.url)), { recursive: true });
  await writeFile(OUTPUT, gif.bytes());
  console.log(`\n${OUTPUT}: ${(gif.bytes().length / 1024 / 1024).toFixed(2)} MB`);
} finally {
  await browser.close();
  server.close();
}
