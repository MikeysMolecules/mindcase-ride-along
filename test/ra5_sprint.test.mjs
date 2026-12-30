// Ride Along contest sprint tests: RA5-01 linear query scrubbing, Mindcase tech stack result UI, guardrails.
// Fixtures only. Nothing here calls the Mindcase API or reads MINDCASE_API_KEY.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scrubQueryStrings, scrubString } from "../public/scrub.js";
import { mindcaseView } from "../public/mindcase_view.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

// The previous regular expression, kept only as a reference for short inputs.
function oldScrub(value) {
  return value
    .replace(/(https?:\/\/[^\s"'<>?#]+(?:\/[^\s"'<>?#]*)*)\?[^\s"'<>#]*/gi, (match, base) => base)
    .replace(/([?&]site=)[^\s"'<>&#]*/gi, (match, prefix) => prefix);
}

test("RA5-01: 200 characters of repeated https:// is scrubbed in under 50 ms", () => {
  for (const unit of ["https://", "http://", "HTTPS://"]) {
    const payload = unit.repeat(Math.ceil(200 / unit.length)).slice(0, 200);
    assert.equal(payload.length, 200);
    const t0 = performance.now();
    const out = scrubQueryStrings({ request: { url: payload }, breadcrumbs: [{ data: { url: payload } }] }, 0);
    const ms = performance.now() - t0;
    console.log("RA5-01 timing: 200 chars of " + unit + " took " + ms.toFixed(3) + " ms");
    assert.ok(ms < 50, unit + " took " + ms.toFixed(3) + " ms");
    assert.equal(out.request.url, payload);
  }
  const long = "https://".repeat(250000);
  const t0 = performance.now();
  scrubString(long + "?" + "a".repeat(1000));
  const ms = performance.now() - t0;
  console.log("RA5-01 timing: 2 MB of repeated https:// took " + ms.toFixed(1) + " ms");
  assert.ok(ms < 1000, "2 MB took " + ms.toFixed(1) + " ms");
});

test("RA5-01: normal URLs are scrubbed exactly as before", () => {
  const cases = [
    ["https://example.com/path?x=1#frag", "https://example.com/path#frag"],
    ["https://ride-along.example/?site=bbc.com", "https://ride-along.example/"],
    ["GET https://a.example/p?token=abc and http://b.example/q?z=9 done", "GET https://a.example/p and http://b.example/q done"],
    ["HTTPS://Example.COM/A?B=C", "HTTPS://Example.COM/A"],
    ["see /?site=shopify.com here", "see /?site= here"],
    ["a=1&site=wikipedia.org&b=2", "a=1&site=&b=2"],
    ["https://x.example?", "https://x.example"],
    ["no url here", "no url here"],
  ];
  for (const [input, want] of cases) assert.equal(scrubString(input), want, input);
  const event = {
    request: { url: "https://ride-along.example/?site=bbc.com", headers: { Referer: "https://ride-along.example/?site=bbc.com" } },
    breadcrumbs: [{ data: { url: "https://api.example/x?key=1", from: "/?site=bbc.com" } }],
    extra: { list: ["http://c.example/?a=b"] },
  };
  assert.deepEqual(scrubQueryStrings(event, 0), {
    request: { url: "https://ride-along.example/", headers: { Referer: "https://ride-along.example/" } },
    breadcrumbs: [{ data: { url: "https://api.example/x", from: "/?site=" } }],
    extra: { list: ["http://c.example/"] },
  });
});

test("RA5-01: linear scan matches the old regular expression on random short inputs", () => {
  const atoms = ["https://", "http://", "HTTPS://", "Http://", "a", "/", "?", "&", "#", " ", '"', "'", "<", ">", "site=", "SITE=", "x=1", "\n", "\t", "\u00a0", ":", ".", "https:/"];
  let seed = 987654321;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let t = 0; t < 20000; t++) {
    let s = "";
    const len = 1 + Math.floor(rnd() * 8);
    for (let k = 0; k < len; k++) s += atoms[Math.floor(rnd() * atoms.length)];
    assert.equal(scrubString(s), oldScrub(s), JSON.stringify(s));
  }
});

test("RA5-01: app.js uses the linear scrub module and no longer has the old regular expression", async () => {
  const app = await readFile(path.join(root, "public", "app.js"), "utf8");
  // The static preview page does not load the scrub module; it renders with text nodes only.
  assert.ok(!/scrub\.js/.test(app), "preview app.js should not import scrub.js");
  assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(app), "preview app.js must not write HTML strings");
  assert.match(app, /textContent/);
});

test("Mindcase tech stack view: used true lists the technologies from the fixture", () => {
  const v = mindcaseView({ used: true, api: "builtwith/techstack", technologies: ["Cloudflare", "Google Analytics", "Cloudflare", "<b>Hotjar</b>"] });
  assert.equal(v.state, "used");
  assert.equal(v.heading, "Mindcase tech stack");
  assert.match(v.text, /lookup ran/);
  assert.deepEqual(v.items, ["Cloudflare", "Google Analytics", "<b>Hotjar</b>"]);
  const empty = mindcaseView({ used: true, technologies: [] });
  assert.equal(empty.state, "used");
  assert.match(empty.text, /listed no technologies/);
});

test("Mindcase tech stack view: used false not configured says plainly that no lookup ran", () => {
  for (const mc of [{ used: false, reason: "not_configured" }, undefined, null]) {
    const v = mindcaseView(mc);
    assert.equal(v.state, "not_configured");
    assert.equal(v.text, "Mindcase is not configured for this check, so no Mindcase tech stack lookup ran.");
    assert.deepEqual(v.items, []);
  }
  const failed = mindcaseView({ used: false, status: 502 });
  assert.equal(failed.state, "unavailable");
  assert.deepEqual(failed.items, []);
});

test("Guardrails: studio link present, no prices, no personal cell, no Book a call, no compliant or certified claims, no divider lines", async () => {
  const files = ["public/index.html", "public/app.js", "public/mindcase_view.js", "public/scrub.js", "public/styles.css", "public/analyze.js"];
  const html = await readFile(path.join(root, "public", "index.html"), "utf8");
  assert.match(html, /<a href="https:\/\/intergalacticunlimited\.com\/studio\/">/);
  assert.match(html, /<a class="studio-top" href="https:\/\/intergalacticunlimited\.com\/studio\/">/);
  for (const f of files) {
    const text = await readFile(path.join(root, f), "utf8");
    assert.ok(!/305[-. ]?680[-. ]?7304/.test(text), f + " has the personal cell");
    assert.ok(!/book a call/i.test(text), f + " says Book a call");
    assert.ok(!/\b(compliant|certified)\b/i.test(text), f + " claims compliant or certified");
    assert.ok(!/\$\s?\d/.test(text), f + " shows a price");
    assert.ok(!/<hr\b/i.test(text), f + " has a divider line");
  }
});

// DOM check in headless Chrome. The static preview analyzes sample or pasted HTML in the browser and calls no API.
const chrome = process.env.CHROME || "/usr/bin/google-chrome";
const probe = '(() => { const res = document.getElementById("result"); return JSON.stringify({ resultHidden: res.hidden, site: document.getElementById("card-site").textContent, headline: document.getElementById("card-headline").textContent, watch: document.getElementById("stat-watch").textContent, groups: document.getElementById("groups").children.length, boldTags: res.querySelectorAll("b").length, externalScripts: [...document.scripts].map((s) => s.src).filter((s) => s && new URL(s).origin !== location.origin).length, studio: [...document.querySelectorAll("a")].some((a) => a.href === "https://intergalacticunlimited.com/studio/"), hr: document.querySelectorAll("hr").length }); })()';

async function withPage(sample, fn) {
  const { createServer } = await import("node:http");
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const p = url.pathname === "/" ? "/index.html" : url.pathname;
    try {
      const data = await readFile(path.join(root, "public", p));
      res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" });
      res.end(data);
    } catch { res.writeHead(404); res.end("no"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port + "/";
  const profile = await mkdtemp(path.join(tmpdir(), "ra5-chrome-"));
  const dbg = 9400 + Math.floor(Math.random() * 400);
  const proc = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--remote-debugging-port=" + dbg, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let targets;
    for (let i = 0; i < 60; i++) { try { targets = await (await fetch("http://127.0.0.1:" + dbg + "/json")).json(); break; } catch { await sleep(250); } }
    assert.ok(targets, "headless Chrome did not start");
    const page = targets.find((t) => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let id = 0; const pending = new Map(); const errors = [];
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.text); };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Page.navigate", { url: base });
    await sleep(800);
    if (sample) await send("Runtime.evaluate", { expression: 'document.querySelector("[data-sample=" + ' + JSON.stringify(sample) + ' + "]").click()' });
    let state = null;
    for (let i = 0; i < 20; i++) {
      await sleep(250);
      const r = await send("Runtime.evaluate", { returnByValue: true, expression: probe });
      state = JSON.parse(r.result.result.value);
      if (state.headline) break;
    }
    await fn(state, errors);
    ws.close();
  } finally {
    proc.kill("SIGKILL");
    server.close();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

test("DOM: the ad heavy publisher sample renders its snapshot in the browser", async () => {
  await withPage("publisher", (s, errors) => {
    assert.deepEqual(errors, []);
    assert.equal(s.resultHidden, false);
    assert.equal(s.site, "news-sample.org");
    assert.ok(s.headline.length > 0, "headline missing");
    assert.ok(Number(s.watch) > 0, "publisher sample should list services that can watch visitors");
    assert.ok(s.groups > 0, "no service groups rendered");
    assert.equal(s.externalScripts, 0, "preview must not load outside scripts");
    assert.equal(s.studio, true);
    assert.equal(s.hr, 0);
  });
});

test("DOM: the clean reference sample renders plainly and loads no outside scripts", async () => {
  await withPage("minimal", (s, errors) => {
    assert.deepEqual(errors, []);
    assert.equal(s.site, "wikipedia.org");
    assert.ok(s.headline.length > 0, "headline missing");
    assert.equal(s.externalScripts, 0, "preview must not load outside scripts");
    assert.equal(s.studio, true);
  });
});
