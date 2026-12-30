// Local preview server for staging only. Serves public/ and GET /api/check?site=
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCheck } from "../worker/fetch_check.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const port = Number(process.env.PORT || 8787);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const hits = new Map();

function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 20;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  // RA-08: CSP and security headers on every local response.
  const sec = {
    "content-security-policy": "default-src 'self'; script-src 'self' https://api.mindcase.co https://browser.sentry-cdn.com; connect-src 'self' https://o4512674962866176.ingest.us.sentry.io; worker-src 'self' blob:; frame-src https://api.mindcase.co; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  };
  if (url.pathname === "/api/check") {
    if (req.method !== "GET") { res.writeHead(405, { ...sec, allow: "GET" }); return res.end(); }
    if (limited(req.socket.remoteAddress)) { res.writeHead(429, { ...sec, "content-type": "application/json" }); return res.end(JSON.stringify({ ok: false, error: "Too many checks in a minute. Wait a moment and try again." })); }
    const out = await runCheck(url.searchParams.get("site") || "", { mindcaseKey: process.env.MINDCASE_API_KEY || "" });
    res.writeHead(out.status === 429 ? 429 : 200, { ...sec, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    return res.end(JSON.stringify(out.body));
  }
  let p;
  // RA-06: malformed percent-encoding is a bad request, not a server crash.
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400, { ...sec, "content-type": "text/plain" }); return res.end("Bad request"); }
  if (p === "/") p = "/index.html";
  const file = path.normalize(path.join(root, p));
  // RA-07: require the path separator so a sibling folder such as public_secret is not treated as inside public/.
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403, sec); return res.end(); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { ...sec, "content-type": types[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404, { ...sec, "content-type": "text/plain" }); res.end("Not found"); }
});
server.listen(port, "127.0.0.1", () => console.log("Ride Along local preview on http://127.0.0.1:" + port));
