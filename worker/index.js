// Cloudflare Worker for Ride Along. STAGED ONLY. Not deployed.
// Serves the static page from the ASSETS binding and answers GET /api/check?site=
// Mindcase: set MINDCASE_API_KEY as a Worker secret to add the Mindcase tech stack lookup.
import { runCheck } from "./fetch_check.js";

// RA-08: security headers on every Worker response (page, API and errors).
export const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'self'; script-src 'self' https://api.mindcase.co https://browser.sentry-cdn.com; connect-src 'self' https://o4512674962866176.ingest.us.sentry.io; worker-src 'self' blob:; frame-src https://api.mindcase.co; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

function withSecurityHeaders(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 20;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/check") {
      if (request.method !== "GET") return withSecurityHeaders(new Response("", { status: 405, headers: { allow: "GET" } }));
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      if (limited(ip)) return withSecurityHeaders(Response.json({ ok: false, error: "Too many checks in a minute. Wait a moment and try again." }, { status: 429 }));
      const out = await runCheck(url.searchParams.get("site") || "", { mindcaseKey: env.MINDCASE_API_KEY || "", checkDns: false });
      return withSecurityHeaders(Response.json(out.body, { status: out.status === 429 ? 429 : 200, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } }));
    }
    if (env.ASSETS) return withSecurityHeaders(await env.ASSETS.fetch(request));
    return withSecurityHeaders(new Response("Not found", { status: 404 }));
  },
};
