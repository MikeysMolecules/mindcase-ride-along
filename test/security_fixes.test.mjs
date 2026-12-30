import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { analyzeHtml, normalizeSite } from "../public/analyze.js";
import { isPrivateAddress, fetchHomepage, mindcaseTechStack } from "../worker/fetch_check.js";
import worker from "../worker/index.js";

const SEC_NAMES = ["content-security-policy", "x-content-type-options", "referrer-policy", "x-frame-options", "permissions-policy"];

// RA-01
test("RA-01: 200 KB of unclosed <script tags is analyzed in under 500 ms", () => {
  for (const unit of ["<script ", "<script>", "<img ", "<"]) {
    const payload = unit.repeat(Math.ceil(200_000 / unit.length)).slice(0, 200_000);
    const t0 = performance.now();
    const r = analyzeHtml(payload, normalizeSite("example.com"));
    const ms = performance.now() - t0;
    console.log("RA-01 timing: 200 KB of " + JSON.stringify(unit) + " took " + ms.toFixed(1) + " ms");
    assert.ok(ms < 500, unit + " took " + ms.toFixed(1) + " ms");
    assert.equal(r.knownCount, 0);
  }
  const big = "<script ".repeat(237_500);
  const t0 = performance.now();
  analyzeHtml(big, normalizeSite("example.com"));
  const ms = performance.now() - t0;
  console.log("RA-01 timing: 1.9 MB of unclosed <script took " + ms.toFixed(1) + " ms");
  assert.ok(ms < 500, "1.9 MB took " + ms.toFixed(1) + " ms");
});

test("RA-01: valid inline <script> blocks are still read", () => {
  const html = '<html><head><script>fbq("init","1")</script><script src="https://static.hotjar.com/c/hotjar-1.js"></script><script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script></head></html>';
  const r = analyzeHtml(html, normalizeSite("example.com"));
  const names = r.knownServices.map((s) => s.name);
  assert.ok(names.includes("Meta pixel"), JSON.stringify(names));
  assert.ok(names.includes("Hotjar"), JSON.stringify(names));
  assert.ok(names.includes("Google Analytics"), JSON.stringify(names));
  // A script with src is an outside load, and uppercase tags still parse.
  const r2 = analyzeHtml('<SCRIPT SRC="https://static.hotjar.com/c/hotjar-1.js"></SCRIPT>', normalizeSite("example.com"));
  assert.ok(r2.knownServices.some((s) => s.name === "Hotjar"), JSON.stringify(r2.knownServices));
  // A closed block after unclosed openings is still found.
  const r3 = analyzeHtml("<script <script <script>fbq('init','1')</script>", normalizeSite("example.com"));
  assert.ok(r3.knownServices.some((s) => s.name === "Meta pixel"), JSON.stringify(r3.knownServices));
});

// RA-02
function trickle(signal, everyMs = 40) {
  let id;
  const body = new ReadableStream({
    start(controller) {
      id = setInterval(() => { try { controller.enqueue(new TextEncoder().encode("a")); } catch { clearInterval(id); } }, everyMs);
      if (signal) signal.addEventListener("abort", () => { clearInterval(id); try { controller.error(new Error("aborted")); } catch {} }, { once: true });
    },
    cancel() { clearInterval(id); },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/html" } });
}

test("RA-02: a slow trickling body is aborted by the timeout", async () => {
  const fake = async (url, init) => trickle(init.signal, 40);
  const t0 = performance.now();
  const out = await fetchHomepage(normalizeSite("example.com"), { fetchImpl: fake, checkDns: false, timeoutMs: 150 });
  const ms = performance.now() - t0;
  console.log("RA-02 timing: trickling body aborted after " + ms.toFixed(1) + " ms (timeout 150 ms)");
  assert.equal(out.ok, false);
  assert.ok(ms < 2000, "took " + ms + " ms");
  assert.ok(ms >= 140, "aborted too early: " + ms + " ms");
});

test("RA-02: a normal body still reads fully within the timeout", async () => {
  const fake = async () => new Response("<html><script src='https://www.googletagmanager.com/gtm.js'></script></html>", { status: 200, headers: { "content-type": "text/html" } });
  const out = await fetchHomepage(normalizeSite("example.com"), { fetchImpl: fake, checkDns: false, timeoutMs: 150 });
  assert.equal(out.ok, true);
  assert.match(out.html, /googletagmanager/);
});

// RA-03
test("RA-03: redirects to ports other than 80 or 443 are refused", async () => {
  for (const loc of ["http://scanme-site.com:6379/", "https://scanme-site.com:8443/admin", "http://scanme-site.com:22/", "https://scanme-site.com:25/"]) {
    const calls = [];
    const fake = async (url) => { calls.push(url); return new Response("", { status: 302, headers: { location: loc } }); };
    const out = await fetchHomepage(normalizeSite("example.com"), { fetchImpl: fake, checkDns: false });
    assert.equal(out.ok, false, loc);
    assert.deepEqual(calls, ["https://example.com/"], loc);
  }
  for (const loc of ["https://www.example.com:443/", "http://www.example.com:80/", "https://www.example.com/"]) {
    const calls = [];
    const fake = async (url) => {
      calls.push(url);
      if (calls.length === 1) return new Response("", { status: 301, headers: { location: loc } });
      return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
    };
    const out = await fetchHomepage(normalizeSite("example.com"), { fetchImpl: fake, checkDns: false });
    assert.equal(out.ok, true, loc);
    assert.equal(calls.length, 2, loc);
  }
});

// RA-05
test("RA-05: IPv6 encodings of private IPv4 addresses are private", () => {
  for (const ip of ["::ffff:7f00:1", "::ffff:a9fe:a9fe", "0:0:0:0:0:ffff:7f00:1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe", "64:ff9b:1:7f00:0:100::", "2002:7f00:1::", "2002:c0a8:101::", "::127.0.0.1", "::ffff:0:7f00:1", "[::ffff:7f00:1]"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});

test("RA-05: public IPv6 and public embedded IPv4 still pass", () => {
  for (const ip of ["2606:4700::1111", "2001:4860:4860::8888", "64:ff9b::808:808", "2002:808:808::", "::ffff:808:808", "::ffff:8.8.8.8", "::8.8.8.8", "8.8.8.8"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

// RA-09
test("RA-09: the Mindcase lookup carries an abort signal", async () => {
  let seen;
  const fake = async (url, init) => { seen = init; return Response.json({ data: [] }); };
  const mc = await mindcaseTechStack("example.com", "test-key-placeholder", { fetchImpl: fake });
  assert.equal(mc.ok, true);
  assert.ok(seen.signal instanceof AbortSignal, "signal missing");
  assert.match(await readFile(new URL("../worker/fetch_check.js", import.meta.url), "utf8"), /signal: AbortSignal\.timeout\(8000\)/);
});

// RA-08 worker
test("RA-08: Worker responses carry CSP and security headers", async () => {
  const assets = { fetch: async () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }) };
  for (const [req, env] of [
    [new Request("https://ride.example/"), { ASSETS: assets }],
    [new Request("https://ride.example/api/check?site="), {}],
    [new Request("https://ride.example/api/check", { method: "POST" }), {}],
    [new Request("https://ride.example/missing"), {}],
  ]) {
    const res = await worker.fetch(req, env);
    for (const h of SEC_NAMES) assert.ok(res.headers.get(h), req.url + " missing " + h);
    assert.match(res.headers.get("content-security-policy"), /default-src 'self'/);
    assert.equal(res.headers.get("x-frame-options"), "DENY");
  }
  const headersFile = await readFile(new URL("../public/_headers", import.meta.url), "utf8");
  for (const h of ["Content-Security-Policy", "X-Content-Type-Options: nosniff", "Referrer-Policy: strict-origin-when-cross-origin", "X-Frame-Options: DENY", "Permissions-Policy"]) assert.ok(headersFile.includes(h), "_headers missing " + h);
});

// RA-06, RA-07, RA-08 local server
function rawGet(port, p) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: p, method: "GET" }, (res) => {
      let body = "";
      res.on("data", (c) => { body += c; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("RA-06 RA-07 RA-08: local server rejects bad encoding and sibling folders, sends security headers", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ridealong-"));
  await cp(new URL("../public", import.meta.url), path.join(dir, "public"), { recursive: true });
  await cp(new URL("../server", import.meta.url), path.join(dir, "server"), { recursive: true });
  await cp(new URL("../worker", import.meta.url), path.join(dir, "worker"), { recursive: true });
  await mkdir(path.join(dir, "public_secret"));
  await writeFile(path.join(dir, "public_secret", "secret.txt"), "sibling secret");
  const port = 18700 + Math.floor(Math.random() * 500);
  const child = spawn(process.execPath, [path.join(dir, "server", "local.mjs")], { env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    await new Promise((resolve, reject) => { child.stdout.once("data", resolve); child.once("exit", (c) => reject(new Error("server exited " + c))); setTimeout(() => reject(new Error("server start timeout")), 5000); });
    const home = await rawGet(port, "/");
    assert.equal(home.status, 200);
    for (const h of SEC_NAMES) assert.ok(home.headers[h], "local / missing " + h);
    assert.match(home.headers["content-security-policy"], /frame-ancestors 'none'/);

    const bad = await rawGet(port, "/%E0%A4%A");
    assert.equal(bad.status, 400);
    const alive = await rawGet(port, "/");
    assert.equal(alive.status, 200, "server should keep running after malformed encoding");

    const sibling = await rawGet(port, "/..%2fpublic_secret%2fsecret.txt");
    assert.equal(sibling.status, 403);
    assert.ok(!sibling.body.includes("sibling secret"));
    const up = await rawGet(port, "/..%2fserver%2flocal.mjs");
    assert.equal(up.status, 403);
    const inside = await rawGet(port, "/app.js");
    assert.equal(inside.status, 200);
  } finally {
    child.kill();
    await rm(dir, { recursive: true, force: true });
  }
});

// RA2-01
import { extractLoads } from "../public/analyze.js";

test("RA2-01: 400 KB of repeated unclosed url( is analyzed in under 500 ms", () => {
  for (const unit of ["url(", "url( ", "URL(", "url(a", "<style>url("]) {
    const payload = unit.repeat(Math.ceil(400_000 / unit.length)).slice(0, 400_000);
    const t0 = performance.now();
    analyzeHtml(payload, normalizeSite("example.com"));
    const ms = performance.now() - t0;
    console.log("RA2-01 timing: 400 KB of " + JSON.stringify(unit) + " took " + ms.toFixed(1) + " ms");
    assert.ok(ms < 500, unit + " took " + ms.toFixed(1) + " ms");
  }
});

test("RA2-01: normal CSS url() forms are still extracted", () => {
  const base = "https://example.com/";
  const cases = [
    ['<style>body{background:url("https://cdn.example.net/bg.png")}</style>', "cdn.example.net"],
    ["<style>a{background:url('https://fonts.gstatic.com/f.woff')}</style>", "fonts.gstatic.com"],
    ["<div style=\"background:url(https://static.hotjar.com/x.png)\"></div>", "static.hotjar.com"],
    ["<style>b{background:URL(https://cdn.segment.com/a.png)}</style>", "cdn.segment.com"],
    ["<style>b{background:url(  'https://a.example.org/a'  )}</style>", "a.example.org"],
  ];
  for (const [html, host] of cases) {
    const hosts = extractLoads(html, base).map((l) => l.host);
    assert.ok(hosts.includes(host), html + " -> " + JSON.stringify(hosts));
  }
  // Unclosed url( does not swallow a later real load.
  const hosts = extractLoads('<img src="https://static.hotjar.com/c/hotjar-1.js"><style>x{background:url(</style>', base).map((l) => l.host);
  assert.ok(hosts.includes("static.hotjar.com"), JSON.stringify(hosts));
});

// RA2-02
test("RA2-02: an HTTPS timeout does not fall back to HTTP", async () => {
  const calls = [];
  const fake = (url, init) => new Promise((resolve, reject) => {
    calls.push(url);
    init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
  });
  const t0 = performance.now();
  const out = await fetchHomepage(normalizeSite("example.com"), { fetchImpl: fake, checkDns: false, timeoutMs: 150 });
  const ms = performance.now() - t0;
  console.log("RA2-02 timing: HTTPS timeout returned after " + ms.toFixed(1) + " ms with " + calls.length + " fetch call(s)");
  assert.equal(out.ok, false);
  assert.equal(out.status, 502);
  assert.deepEqual(calls, ["https://example.com/"]);
  assert.ok(ms < 1000, "took " + ms + " ms");
});

test("RA2-02: a plain HTTPS connection failure still falls back to HTTP", async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    if (url.startsWith("https://")) throw new TypeError("fetch failed");
    return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  const out = await fetchHomepage(normalizeSite("example.com"), { fetchImpl: fake, checkDns: false });
  assert.equal(out.ok, true);
  assert.deepEqual(calls, ["https://example.com/", "http://example.com/"]);
});

test("Preview loads no badge or session replay script, and CSP allows only same origin", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const headers = await readFile(new URL("../public/_headers", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["./app.js"]);
  assert.ok(!/sentry/i.test(html), "no session replay on the preview");
  assert.match(headers, /script-src 'self';/);
  assert.match(headers, /connect-src 'self';/);
  assert.ok(!/sentry/i.test(headers), "preview CSP does not allow session replay hosts");
});
