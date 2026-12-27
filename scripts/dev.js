// Runs the whole site locally: the staged pages plus the real API code from
// src/, backed by an in-process Postgres. Nothing here touches the Neon
// database, and accounts and comments vanish when the server stops.
// Usage: npm run dev   (PORT=8787 by default)
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

globalThis.crypto ??= crypto.webcrypto;
require("./stage.js");
const { createLocalDb } = require("../test/support/local-db.js");

const PORT = Number(process.env.PORT || 8787);
const ROOT = path.join(__dirname, "..", ".deploy");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2",
  ".xml": "application/xml", ".txt": "text/plain",
};

function serveAsset(request) {
  let file = path.join(ROOT, decodeURIComponent(new URL(request.url).pathname));
  if (!file.startsWith(ROOT)) return new Response("Not found", { status: 404 });
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  const found = fs.existsSync(file);
  if (!found) file = path.join(ROOT, "404.html");
  return new Response(fs.readFileSync(file), {
    status: found ? 200 : 404,
    headers: { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" },
  });
}

async function main() {
  const { default: worker } = await import("../src/worker.js");
  const { sql } = await createLocalDb();
  const unlimited = { limit: async () => ({ success: true }) };
  const env = {
    SQL: sql,
    JWT_SECRET: crypto.randomBytes(32).toString("hex"),
    AUTH_LIMITER: unlimited,
    WRITE_LIMITER: unlimited,
    ASSETS: { fetch: async (request) => serveAsset(request) },
  };

  http
    .createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const hasBody = chunks.length && req.method !== "GET" && req.method !== "HEAD";
      const request = new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method,
        headers: req.headers,
        body: hasBody ? Buffer.concat(chunks) : undefined,
      });
      const response = await worker.fetch(request, env, {});
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    })
    .listen(PORT, "127.0.0.1", () => console.log(`Shelf&Stir is running at http://localhost:${PORT} with a temporary local database`));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
