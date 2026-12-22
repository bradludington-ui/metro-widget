// Shared pieces for the browser tests: a tiny static server for the repo, a
// Chromium launcher, and a browser context that never loads Cloudflare's
// analytics beacon (tests mock every /api/ call themselves).
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
                ".webmanifest": "application/manifest+json", ".png": "image/png" };

export async function startServer() {
  const srv = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise(r => srv.close(r)) };
}

// The cloud sandbox this was written in has Chromium at a fixed path; GitHub
// Actions installs Playwright's own.
export async function launch() {
  try { return await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }); }
  catch { return chromium.launch(); }
}

export async function newContext(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.route("https://static.cloudflareinsights.com/**", r => r.abort());
  return ctx;
}
