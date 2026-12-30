// Headless Chrome render check via DevTools protocol. Local copy only.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const chrome = process.env.CHROME || "/root/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome";
const baseUrl = process.argv[2] || "http://127.0.0.1:8791/";
const outDir = process.argv[3] || "./_work/proof";
mkdirSync(outDir, { recursive: true });
const port = 9333;
const proc = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=" + port, "--user-data-dir=/tmp/ra_chrome_profile", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 40; i++) { try { targets = await (await fetch("http://127.0.0.1:" + port + "/json")).json(); break; } catch { await sleep(250); } }
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method) events.push(d); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
await send("Browser.grantPermissions", { origin: new URL(baseUrl).origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }).catch(() => {});

const report = { baseUrl, widths: {}, consoleErrors: [], exceptions: [], logErrors: [], checks: {} };
function collect() {
  for (const e of events.splice(0)) {
    if (e.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(e.params.type)) report.consoleErrors.push(e.params.args.map((a) => a.value ?? a.description).join(" "));
    if (e.method === "Runtime.exceptionThrown") report.exceptions.push(e.params.exceptionDetails.text + " " + (e.params.exceptionDetails.exception?.description || ""));
    if (e.method === "Log.entryAdded" && ["error"].includes(e.params.entry.level)) report.logErrors.push(e.params.entry.text + " " + (e.params.entry.url || ""));
  }
}
async function evalJs(expr) { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; }
async function shot(name) { const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }); writeFileSync(outDir + "/" + name, Buffer.from(r.result.data, "base64")); }

const probe = `(() => {
  const de = document.documentElement;
  const card = document.getElementById("snapshot");
  const btns = ["copy-image","copy-link"].map((i) => { const b = document.getElementById(i); const r = b.getBoundingClientRect(); return { id: i, text: b.textContent.trim(), visible: r.width > 0 && r.height > 0, inCard: card.contains(b) }; });
  const h1 = document.querySelector("h1").getBoundingClientRect();
  const hook = document.querySelector(".hook").textContent.trim();
  const form = document.getElementById("check-form").getBoundingClientRect();
  return {
    scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, horizontalOverflow: de.scrollWidth > de.clientWidth,
    h1: document.querySelector("h1").textContent.trim(), hook,
    heroVisibleIn800: h1.top < 800 && form.bottom < 800,
    resultHidden: document.getElementById("result").hidden,
    headline: document.getElementById("card-headline").textContent,
    stats: ["stat-watch","stat-known","stat-other"].map((i) => document.getElementById(i).textContent),
    buttons: btns,
    cardLink: document.getElementById("card-link").textContent,
    badgeHidden: document.getElementById("mindcase-badge-slot").hidden,
    status: document.getElementById("status").textContent,
    groups: [...document.querySelectorAll(".group h3")].map((h) => h.textContent),
    reducedMotionRule: [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.media && /prefers-reduced-motion/.test(r.media.mediaText)); } catch { return false; } }),
  };
})()`;

for (const width of [1440, 1024, 768, 390]) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: width === 390 ? 844 : 900, deviceScaleFactor: 1, mobile: width === 390 });
  events.length = 0;
  await send("Page.navigate", { url: baseUrl });
  await sleep(1500);
  const home = await evalJs(probe);
  await shot("home_" + width + ".png");
  await send("Page.navigate", { url: baseUrl + "?site=shopify.com" });
  await sleep(6000);
  const res = await evalJs(probe);
  await shot("result_shopify_" + width + ".png");
  collect();
  report.widths[width] = { home, result: res };
}
// Copy buttons on the result
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: baseUrl + "?site=bbc.com" });
await sleep(6000);
await send("Page.bringToFront");
await send("Emulation.setFocusEmulationEnabled", { enabled: true });
await evalJs('document.getElementById("copy-link").click()');
await sleep(500);
report.checks.copyLinkStatus = await evalJs('document.getElementById("copy-status").textContent');
report.checks.clipboardText = await evalJs('navigator.clipboard.readText().catch((e) => "read failed: " + e.message)');
await evalJs('document.getElementById("copy-image").click()');
await sleep(1500);
report.checks.copyImageStatus = await evalJs('document.getElementById("copy-status").textContent');
report.checks.clipboardTypes = await evalJs('navigator.clipboard.read().then((items) => items.map((i) => i.types.join(",")).join(" | ")).catch((e) => "read failed: " + e.message)');
report.checks.bbcHeadline = await evalJs('document.getElementById("card-headline").textContent');
await shot("result_bbc_1440.png");
// error path
await send("Page.navigate", { url: baseUrl + "?site=nytimes.com" });
await sleep(5000);
report.checks.botWallStatus = await evalJs('document.getElementById("status").textContent');
report.checks.botWallResultHidden = await evalJs('document.getElementById("result").hidden');
await shot("error_nytimes_1440.png");
// keyboard focus ring
await send("Page.navigate", { url: baseUrl });
await sleep(1200);
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
report.checks.firstTabFocus = await evalJs('document.activeElement.className + "|" + document.activeElement.textContent.trim() + "|" + getComputedStyle(document.activeElement).outlineStyle + " " + getComputedStyle(document.activeElement).outlineWidth');
collect();
writeFileSync(outDir + "/render_report.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
ws.close(); proc.kill();
process.exit(0);
