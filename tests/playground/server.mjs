// Serves the playground over HTTP at /dentelle, the address it has online: its page
// loads every file from /dentelle/, so it cannot be opened from the file system.
//
// Run `npm run playground`, which builds the library and copies it next to the page
// as playground/dentelle.js first. HOST and PORT choose where it listens (default
// 127.0.0.1, on a free port). HOST=0.0.0.0 makes it reachable from other devices on
// the local network.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../playground/", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
};

/** Maps a URL path under /dentelle to a file of playground/, or throws. */
function resolve(pathname) {
  if (pathname === "/dentelle" || pathname === "/dentelle/") return join(ROOT, "index.html");
  if (!pathname.startsWith("/dentelle/")) throw new Error(`not the playground: ${pathname}`);
  const file = join(ROOT, normalize(pathname.slice("/dentelle/".length)));
  if (!file.startsWith(ROOT)) throw new Error(`outside the playground: ${pathname}`);
  return file;
}

/** Starts the server. Port 0 picks a free one. Resolves once it listens. */
export function startServer({ host = "127.0.0.1", port = 0 } = {}) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://x").pathname);
      const file = resolve(pathname);
      const type = TYPES[extname(file)];
      if (!type || file.endsWith(sep)) throw new Error(`not a playground file: ${pathname}`);
      const body = await readFile(file);
      response.writeHead(200, { "content-type": type, "cache-control": "no-store" });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolvePromise({ server, port: server.address().port }));
  });
}

// Run directly (not imported): process.argv[1] is this file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST ?? "127.0.0.1";
  const { port } = await startServer({ host, port: Number(process.env.PORT ?? 0) });
  const hosts = host === "0.0.0.0"
    ? Object.values(networkInterfaces()).flat().filter((entry) => entry.family === "IPv4").map((entry) => entry.address)
    : [host];
  for (const name of hosts) console.log(`http://${name}:${port}/dentelle`);
  console.log("Ctrl+C to stop.");
}
