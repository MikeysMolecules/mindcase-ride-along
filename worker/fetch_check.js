// Shared server side fetch with SSRF guards. Runs in Node (local server, tests) and in the Worker.
import { normalizeSite, analyzeHtml, headline } from "../public/analyze.js";

const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 12000;
const UA = "Mozilla/5.0 (compatible; RideAlongCheck/1.0; +https://intergalacticunlimited.com)";

// RA-05: expand an IPv6 address into 8 hextets, or null if it is not valid IPv6.
function expandIpv6(input) {
  let s = String(input || "").toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!s.includes(":")) return null;
  const dotted = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (dotted) {
    const o = dotted.slice(1).map(Number);
    if (o.some((n) => n > 255)) return null;
    s = s.slice(0, dotted.index) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part) => (part === "" ? [] : part.split(":"));
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  let groups;
  if (halves.length === 2) {
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return null;
    groups = [...head, ...Array(fill).fill("0"), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

function hextetsToIpv4(hi, lo) {
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

export function isPrivateAddress(ip) {
  const s = String(ip || "").toLowerCase();
  if (s.includes(":")) {
    if (s === "::1" || s === "::") return true;
    const bare = s.replace(/^\[|\]$/g, "");
    if (/^f[cd]/.test(bare) || /^fe[89ab]/.test(bare)) return true;
    const g = expandIpv6(bare);
    if (g) {
      const zeros = (from, to) => g.slice(from, to).every((x) => x === 0);
      // IPv4-mapped ::ffff:0:0/96 (dotted or hex form) and deprecated IPv4-compatible ::/96.
      if (zeros(0, 5) && g[5] === 0xffff) return isPrivateAddress(hextetsToIpv4(g[6], g[7]));
      // IPv4-translated ::ffff:0:0/96.
      if (zeros(0, 4) && g[4] === 0xffff && g[5] === 0) return isPrivateAddress(hextetsToIpv4(g[6], g[7]));
      if (zeros(0, 6) && !(g[6] === 0 && g[7] <= 1)) return isPrivateAddress(hextetsToIpv4(g[6], g[7]));
      // NAT64 well known prefix 64:ff9b::/96.
      if (g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6)) return isPrivateAddress(hextetsToIpv4(g[6], g[7]));
      // NAT64 local use prefix 64:ff9b:1::/48 (RFC 6052: IPv4 in bits 48-63 and 72-87, u octet bits 64-71).
      if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return isPrivateAddress(hextetsToIpv4(g[3], ((g[4] & 0xff) << 8) | (g[5] >> 8)));
      // 6to4 2002::/16: IPv4 in bits 16-47.
      if (g[0] === 0x2002) return isPrivateAddress(hextetsToIpv4(g[1], g[2]));
    }
    return false;
  }
  const p = s.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

// Node only: resolve the host and refuse private answers. The Worker cannot resolve DNS,
// so it relies on the platform refusing private and internal destinations.
async function nodePublicCheck(host) {
  let dns;
  try { dns = await import("node:dns/promises"); } catch { return true; }
  try {
    const answers = await dns.lookup(host, { all: true });
    return answers.length > 0 && answers.every((a) => !isPrivateAddress(a.address));
  } catch { return false; }
}

// RA-02: the body read stops when the request signal aborts, so a slow trickling body cannot outlive the timeout.
async function readLimited(res, signal) {
  const aborted = () => Object.assign(new Error("aborted"), { name: "AbortError" });
  if (signal && signal.aborted) { try { await res.body?.cancel(); } catch {} throw aborted(); }
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) {
    const text = await res.text();
    if (signal && signal.aborted) throw aborted();
    return text.slice(0, MAX_BYTES);
  }
  const onAbort = () => { reader.cancel().catch(() => {}); };
  if (signal) signal.addEventListener("abort", onAbort, { once: true });
  try {
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (signal && signal.aborted) throw aborted();
      if (done) break;
      chunks.push(value);
      total += value.length;
      if (total >= MAX_BYTES) { try { await reader.cancel(); } catch {} break; }
    }
    const buf = new Uint8Array(Math.min(total, MAX_BYTES));
    let off = 0;
    for (const c of chunks) { const n = Math.min(c.length, buf.length - off); buf.set(c.subarray(0, n), off); off += n; if (off >= buf.length) break; }
    return new TextDecoder("utf-8").decode(buf);
  } finally {
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

// RA-03: only standard web ports (80, 443, or none meaning the default) may be fetched, on every hop.
function portAllowed(href) {
  const port = new URL(href).port;
  return port === "" || port === "80" || port === "443";
}

export async function fetchHomepage(site, opts = {}) {
  const doFetch = opts.fetchImpl || fetch;
  const checkDns = opts.checkDns !== false;
  // RA-02: one deadline covers headers and body. Tests may pass a shorter opts.timeoutMs.
  const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : TIMEOUT_MS;
  let url = "https://" + site.host + "/";
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const u = new URL(url);
    const n = normalizeSite(u.href);
    if (!n.ok) return { ok: false, status: 400, error: "The site redirected to an address we cannot check." };
    if (!portAllowed(url)) return { ok: false, status: 400, error: "The site redirected to an address we cannot check." };
    if (checkDns && !(await nodePublicCheck(u.hostname))) return { ok: false, status: 400, error: "Only public websites can be checked." };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      let res;
      try {
        res = await doFetch(url, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" } });
      } catch (err) {
        // RA2-02: a timeout or abort already used the full deadline, so do not spend a second one on http://.
        const timedOut = ctrl.signal.aborted || (err && (err.name === "AbortError" || err.name === "TimeoutError"));
        if (!timedOut && url.startsWith("https://") && i === 0) { url = "http://" + site.host + "/"; continue; }
        return { ok: false, status: 502, error: "We could not reach that website. Check the spelling and try again." };
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get("location");
        if (!loc) return { ok: false, status: 502, error: "That website sent a redirect we could not follow." };
        try { url = new URL(loc, url).href; } catch { return { ok: false, status: 502, error: "That website sent a redirect we could not follow." }; }
        try { await res.body?.cancel(); } catch {}
        continue;
      }
      if (res.status === 403 || res.status === 401 || res.status === 429 || res.status === 503) {
        return { ok: false, status: 422, error: "That website did not let an automatic check read its homepage, so we have no result to show." };
      }
      if (!res.ok) return { ok: false, status: 422, error: "That website answered with an error, so we have no result to show." };
      const type = res.headers.get("content-type") || "";
      if (type && !/html|xml/i.test(type)) return { ok: false, status: 422, error: "That address did not return a web page." };
      let html;
      try {
        html = await readLimited(res, ctrl.signal);
      } catch {
        return { ok: false, status: 502, error: "We could not reach that website. Check the spelling and try again." };
      }
      if (/captcha-delivery\.com|cf-chl-|challenge-platform|_Incapsula_Resource/i.test(html) && html.length < 20000) {
        return { ok: false, status: 422, error: "That website showed a bot check instead of its homepage, so we have no result to show." };
      }
      return { ok: true, html, finalUrl: url, finalHost: new URL(url).hostname };
    } finally {
      // RA-02: cleared only after the body has been read (or the hop ended), so the abort also covers slow bodies.
      clearTimeout(t);
    }
  }
  return { ok: false, status: 502, error: "That website redirected too many times." };
}

// Mindcase path. Used for the live contest entry once a server side key is configured.
// Calls Mindcase builtwith/techstack for the domain. Never exposes the key to the browser.
export async function mindcaseTechStack(domain, apiKey, opts = {}) {
  const doFetch = opts.fetchImpl || fetch;
  const res = await doFetch("https://api.mindcase.co/v1/data/builtwith/techstack/run?wait=true", {
    method: "POST",
    headers: { authorization: "Bearer " + apiKey, "content-type": "application/json" },
    body: JSON.stringify({ params: { domains: [domain] } }),
    signal: AbortSignal.timeout(8000), // RA-09: a slow Mindcase answer cannot hold the check open.
  });
  if (!res.ok) return { ok: false, status: res.status };
  const json = await res.json();
  const rows = Array.isArray(json.data) ? json.data : [];
  const techs = [];
  for (const row of rows) {
    const t = row && row.technologies;
    if (Array.isArray(t)) for (const x of t) techs.push(typeof x === "string" ? x : (x && (x.name || x.technology || x.Name)) || "");
    else if (t && typeof t === "object") for (const v of Object.values(t)) {
      if (Array.isArray(v)) for (const x of v) techs.push(typeof x === "string" ? x : (x && (x.name || x.technology)) || "");
    }
  }
  return { ok: true, technologies: [...new Set(techs.filter(Boolean))].sort(), jobId: json.job_id || null };
}

export async function runCheck(input, opts = {}) {
  const site = normalizeSite(input);
  if (!site.ok) return { status: 400, body: { ok: false, error: site.error } };
  const page = await fetchHomepage(site, opts);
  if (!page.ok) return { status: page.status, body: { ok: false, error: page.error, site: site.domain } };
  const finalSite = normalizeSite(page.finalUrl) ;
  const effective = finalSite.ok ? { host: site.host, domain: site.domain } : site;
  const result = analyzeHtml(page.html, effective);
  result.finalHost = page.finalHost;
  result.headline = headline(result);
  result.source = "page_code";
  result.checkedAt = new Date().toISOString();
  if (opts.mindcaseKey) {
    try {
      const mc = await mindcaseTechStack(site.domain, opts.mindcaseKey, opts);
      result.mindcase = mc.ok ? { used: true, api: "builtwith/techstack", technologies: mc.technologies } : { used: false, status: mc.status };
    } catch { result.mindcase = { used: false, status: 0 }; }
  } else {
    result.mindcase = { used: false, reason: "not_configured" };
  }
  return { status: 200, body: { ok: true, result } };
}
