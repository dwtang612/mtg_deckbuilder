// Serves the built site in out/ to the browser tests, the way a static host does.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".txt": "text/plain", ".woff2": "font/woff2", ".ico": "image/x-icon", ".svg": "image/svg+xml",
};

const [port, folder] = process.argv.slice(2);

createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://site").pathname));
  try {
    if (!path.startsWith(`${folder}/`)) throw new Error("outside the site's folder");
    const inside = path.slice(folder.length);
    const file = join("out", inside.endsWith("/") ? `${inside}index.html` : inside);
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404, { "Content-Type": TYPES[".html"] });
    response.end(await readFile("out/404.html"));
  }
}).listen(Number(port), "127.0.0.1", () => console.log("The built site is ready."));
