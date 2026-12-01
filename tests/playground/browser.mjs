// Shared browser harness for the playground checks.
import { chromium } from "playwright-core";
import { startServer } from "./server.mjs";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

let serverPromise = null;
const browsers = new Set();
const contexts = new Set();

function sharedServer() {
  serverPromise ??= startServer();
  return serverPromise;
}

export async function launch() {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  browsers.add(browser);
  return browser;
}

export async function openPlayground(browser, {
  path = "/dentelle",
  reducedMotion = false,
  viewport = { width: 1440, height: 900 },
  context,
} = {}) {
  const { port } = await sharedServer();
  const url = (p) => `http://127.0.0.1:${port}${p}`;
  if (!context) {
    context = await browser.newContext({ viewport, reducedMotion: reducedMotion ? "reduce" : "no-preference" });
    contexts.add(context);
  }
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => {
    // Browsers ask for /favicon.ico on their own; the page has none, so that 404 is not a page error.
    if (message.type() === "error" && !message.location().url.endsWith("/favicon.ico")) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(url(path), { waitUntil: "load" });
  return { page, context, errors, url };
}

/** Standard deviation of the luminance (0 to 255) of a screenshot of `selector`. */
export async function luminanceSpread(page, selector) {
  const png = await page.locator(selector).screenshot();
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const n = data.length / 4;
    let sum = 0, sumSq = 0;
    for (let i = 0; i < data.length; i += 4) {
      const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += y;
      sumSq += y * y;
    }
    const mean = sum / n;
    return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  }, png.toString("base64"));
}

export async function closeAll() {
  for (const context of contexts) await context.close().catch(() => {});
  contexts.clear();
  for (const browser of browsers) await browser.close().catch(() => {});
  browsers.clear();
  if (serverPromise) {
    const { server } = await serverPromise;
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    serverPromise = null;
  }
}
