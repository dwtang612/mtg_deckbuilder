// Serves the built site in out/ to the browser tests, with the headers Vercel will send.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".txt": "text/plain", ".woff2": "font/woff2", ".ico": "image/x-icon", ".svg": "image/svg+xml",
  ".png": "image/png",
};

const { headers } = JSON.parse(await readFile("vercel.json", "utf8"));
const HEADERS = Object.fromEntries(headers[0].headers.map(({ key, value }) => [key, value]));

createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://site").pathname));
  const file = join("out", path.endsWith("/") ? `${path}index.html` : path);
  try {
    const body = await readFile(file);
    response.writeHead(200, { ...HEADERS, "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404, { ...HEADERS, "Content-Type": TYPES[".html"] });
    response.end(await readFile("out/404.html"));
  }
}).listen(Number(process.argv[2]), "127.0.0.1", () => console.log("The built site is ready."));
