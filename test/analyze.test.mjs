import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeSite, analyzeHtml, registrableDomain, isFirstParty, headline, extractLoads } from "../public/analyze.js";
import { isPrivateAddress, fetchHomepage, runCheck, mindcaseTechStack } from "../worker/fetch_check.js";

const proof = new URL("./fixtures/", import.meta.url);
const page = (n) => readFile(new URL(n, proof), "utf8");

test("normalizeSite accepts plain names and urls", () => {
  assert.equal(normalizeSite("wikipedia.org").domain, "wikipedia.org");
  assert.equal(normalizeSite("https://www.bbc.com/news").host, "www.bbc.com");
  assert.equal(normalizeSite("WWW.Shopify.com/").domain, "shopify.com");
});

test("normalizeSite rejects bad or private input", () => {
  for (const bad of ["", "localhost", "127.0.0.1", "http://10.0.0.1/", "ftp://example.com", "intranet", "printer.local", "user:pw@example.com", "a".repeat(400) + ".com"]) {
    assert.equal(normalizeSite(bad).ok, false, bad);
  }
});

test("registrable domains and first party siblings", () => {
  assert.equal(registrableDomain("static.files.bbci.co.uk"), "bbci.co.uk");
  assert.equal(registrableDomain("www.bbc.com"), "bbc.com");
  assert.equal(isFirstParty("static.files.bbci.co.uk", "bbc.com"), true);
  assert.equal(isFirstParty("shopify-assets.shopifycdn.com", "shopify.com"), true);
  assert.equal(isFirstParty("www.googletagmanager.com", "shopify.com"), false);
  assert.equal(isFirstParty("en.wikipedia.org", "wikipedia.org"), true);
});

test("private address detection", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "169.254.169.254", "0.0.0.0", "::1", "fd00::1", "::ffff:10.0.0.1", "100.64.0.1"]) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
});

test("plain links are not counted as loads", () => {
  const loads = extractLoads('<a href="https://twitter.com/x">x</a><script src="https://www.googletagmanager.com/gtm.js"></script>', "https://example.com/");
  assert.deepEqual(loads.map((l) => l.host), ["www.googletagmanager.com"]);
});

test("synthetic page finds known watchers", () => {
  const html = '<html><head><script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script><script>fbq("init","1")</script><script src="https://static.hotjar.com/c/hotjar-1.js"></script><link rel="stylesheet" href="https://fonts.googleapis.com/css"></head></html>';
  const r = analyzeHtml(html, normalizeSite("example.com"));
  const names = r.knownServices.map((s) => s.name);
  assert.ok(names.includes("Google Analytics"));
  assert.ok(names.includes("Meta pixel"));
  assert.ok(names.includes("Hotjar"));
  assert.ok(names.includes("Google Fonts"));
  assert.equal(r.watcherCount, 3);
  assert.match(headline(r), /3 outside services that can watch visitors/);
});

test("real saved page: intergalacticunlimited.com loads Google tag", async () => {
  const r = analyzeHtml(await page("page_intergalacticunlimited.com.html"), normalizeSite("intergalacticunlimited.com"));
  assert.ok(r.knownServices.some((s) => s.name === "Google Analytics"), JSON.stringify(r.knownServices));
  assert.ok(r.watcherCount >= 1);
});

test("real saved page: bbc.com loads Piano and ad services, own bbci hosts are first party", async () => {
  const r = analyzeHtml(await page("page_www.bbc.com.html"), normalizeSite("bbc.com"));
  assert.ok(r.knownServices.some((s) => s.name === "Piano paywall"), JSON.stringify(r.knownServices));
  assert.ok(!r.otherOutsideHosts.some((h) => h.endsWith("bbci.co.uk")), JSON.stringify(r.otherOutsideHosts));
});

test("real saved page: shopify.com loads Google Tag Manager, own cdn is first party", async () => {
  const r = analyzeHtml(await page("page_www.shopify.com.html"), normalizeSite("shopify.com"));
  assert.ok(r.knownServices.some((s) => s.name === "Google Tag Manager"), JSON.stringify(r.knownServices));
  assert.equal(r.tagManagerPresent, true);
  assert.ok(!r.otherOutsideHosts.some((h) => h.includes("shopifycdn")), JSON.stringify(r.otherOutsideHosts));
  assert.ok(!r.knownServices.some((s) => /Snap|TikTok|Pinterest/.test(s.name)), "social profile links must not count: " + JSON.stringify(r.knownServices));
});

test("real saved page: wikipedia.org has no visitor watchers", async () => {
  const r = analyzeHtml(await page("page_wikipedia.org.html"), normalizeSite("wikipedia.org"));
  assert.equal(r.watcherCount, 0, JSON.stringify(r.knownServices));
});

test("fetchHomepage reports bot wall pages honestly", async () => {
  const body = await page("page_www.nytimes.com.html");
  const fake = async () => new Response(body, { status: 403, headers: { "content-type": "text/html" } });
  const out = await fetchHomepage(normalizeSite("nytimes.com"), { fetchImpl: fake, checkDns: false });
  assert.equal(out.ok, false);
  assert.match(out.error, /did not let/);
});

test("fetchHomepage follows redirects and rechecks each hop", async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    if (url === "https://example.com/") return new Response("", { status: 301, headers: { location: "https://www.example.com/" } });
    return new Response("<html><script src='https://www.googletagmanager.com/gtm.js'></script></html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  const out = await runCheck("example.com", { fetchImpl: fake, checkDns: false });
  assert.equal(out.status, 200);
  assert.deepEqual(calls, ["https://example.com/", "https://www.example.com/"]);
  assert.equal(out.body.result.tagManagerPresent, true);
  assert.equal(out.body.result.mindcase.used, false);
});

test("fetchHomepage refuses redirect to private host", async () => {
  const fake = async () => new Response("", { status: 302, headers: { location: "http://localhost/admin" } });
  const out = await fetchHomepage(normalizeSite("example.com"), { fetchImpl: fake, checkDns: false });
  assert.equal(out.ok, false);
});

test("Mindcase lookup parses technologies and sends the key only as a header", async () => {
  let seen;
  const fake = async (url, init) => { seen = { url, init }; return Response.json({ job_id: "j1", data: [{ domain: "example.com", technologies: [{ name: "Google Analytics" }, "Hotjar"] }] }); };
  const mc = await mindcaseTechStack("example.com", "test-key-placeholder", { fetchImpl: fake });
  assert.equal(mc.ok, true);
  assert.deepEqual(mc.technologies, ["Google Analytics", "Hotjar"]);
  assert.match(seen.url, /^https:\/\/api\.mindcase\.co\/v1\/data\/builtwith\/techstack\/run/);
  assert.equal(seen.init.headers.authorization, "Bearer test-key-placeholder");
});

test("preview page loads no third party scripts and offers JSON export", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["./app.js"]);
  assert.ok(!/sentry|badge\.js/i.test(html), "no session replay or badge script on the preview");
  assert.match(html, /Copy Snapshot JSON/);
  assert.match(html, /Download JSON/);
});

test("headline matches known services that do not watch visitors", async () => {
  const r = analyzeHtml(await page("page_www.bbc.com.html"), normalizeSite("bbc.com"));
  assert.equal(r.knownCount, 1);
  assert.equal(headline(r), "bbc.com loads 1 outside service, and none of them are on our visitor watching list.");
});

test("a known service host is not also listed as other outside", async () => {
  const r = analyzeHtml('<html><body><script src="https://static.cloudflareinsights.com/beacon.min.js"></script></body></html>', normalizeSite("example.com"));
  assert.ok(r.knownServices.some((s) => s.name === "Cloudflare Web Analytics"));
  assert.deepEqual(r.otherOutsideHosts, []);
});
