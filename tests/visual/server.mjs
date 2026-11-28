// Serves the repository root over HTTP: Chrome refuses ES modules over file://.
//
// Imported by checks.mjs, or run on its own to open the harness in a browser:
//   node tests/visual/server.mjs
// HOST and PORT choose where it listens (default 127.0.0.1, on a free port).
// HOST=0.0.0.0 makes it reachable from other devices on the local network.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
};

/** Starts the server. Port 0 picks a free one. Resolves once it listens. */
export function startServer({ host = "127.0.0.1", port = 0 } = {}) {
  const server = createServer(async (request, response) => {
    try {
      // Malformed escapes throw here, and paths outside the repository are refused: both are a 404.
      const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname));
      const file = join(ROOT, path);
      if (!file.startsWith(ROOT) || file.endsWith(sep)) throw new Error(`not a file of the repository: ${path}`);
      const body = await readFile(file);
      response.writeHead(200, {
        "content-type": TYPES[extname(file)] ?? "application/octet-stream",
        // Every run must load the dist/ it just built.
        "cache-control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve({ server, port: server.address().port }));
  });
}

// Run directly (not imported): process.argv[1] is this file. It is undefined under node -e.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST ?? "127.0.0.1";
  const { port } = await startServer({ host, port: Number(process.env.PORT ?? 0) });
  const hosts = host === "0.0.0.0"
    ? Object.values(networkInterfaces()).flat().filter((entry) => entry.family === "IPv4").map((entry) => entry.address)
    : [host];
  for (const name of hosts) console.log(`http://${name}:${port}/tests/visual/harness.html?stats`);
  console.log("Ctrl+C to stop.");
}
