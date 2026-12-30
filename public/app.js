import { analyzeHtml, headline, CATEGORIES, normalizeSite } from "./analyze.js";

const SAMPLES = {
  minimal: {
    site: "wikipedia.org",
    html: '<!doctype html><html><head><title>Wikipedia</title><link rel="stylesheet" href="https://upload.wikimedia.org/static/main.css"></head><body><h1>Wikipedia</h1></body></html>'
  },
  publisher: {
    site: "news-sample.org",
    html: '<!doctype html><html><head><script src="https://www.googletagmanager.com/gtm.js?id=GTM-DEMO"></script><script src="https://connect.facebook.net/en_US/fbevents.js"></script><script src="https://static.hotjar.com/c/hotjar-1.js"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/reset.css"></head><body><main>News Sample</main></body></html>'
  },
  commerce: {
    site: "shop-sample.org",
    html: '<!doctype html><html><head><script src="https://www.google-analytics.com/analytics.js"></script><script src="https://analytics.tiktok.com/i18n/pixel/events.js"></script><script src="https://js.stripe.com/v3/"></script><script src="https://cdn.shopify.com/s/files/theme.js"></script></head><body><main>Shop Sample</main></body></html>'
  }
};

let lastResult = null;

function markStale(isStale) {
  const resEl = document.getElementById("result");
  const noteEl = document.getElementById("stale-note");
  if (resEl) resEl.classList.toggle("is-stale", Boolean(isStale));
  if (noteEl) noteEl.hidden = !isStale;
}

function render(rawSite, rawHtml) {
  const status = document.getElementById("status");
  const html = String(rawHtml || "");
  if (!html.trim()) {
    lastResult = null;
    markStale(true);
    status.textContent = "Paste homepage HTML or pick a sample.";
    return;
  }
  const siteObj = normalizeSite(String(rawSite || ""));
  if (!siteObj || siteObj.error) {
    lastResult = null;
    markStale(true);
    status.textContent = (siteObj && siteObj.error) || "Enter a valid site domain such as wikipedia.org.";
    return;
  }

  markStale(false);
  const r = analyzeHtml(html, siteObj);
  r.headline = headline(r);
  lastResult = r;

  document.getElementById("card-site").textContent = r.site;
  document.getElementById("card-headline").textContent = r.headline;
  document.getElementById("stat-watch").textContent = String(r.watcherCount);
  document.getElementById("stat-known").textContent = String(r.knownCount);
  document.getElementById("stat-other").textContent = String(r.otherOutsideCount);

  const groups = document.getElementById("groups");
  groups.replaceChildren();
  const byCat = new Map();
  for (const s of r.knownServices) {
    if (!byCat.has(s.category)) byCat.set(s.category, []);
    byCat.get(s.category).push(s.name);
  }
  if (r.otherOutsideHosts.length) byCat.set("other", r.otherOutsideHosts);
  if (byCat.size === 0) {
    const empty = document.createElement("div");
    empty.className = "group";
    const h = document.createElement("h3");
    h.textContent = "No outside third-party services detected";
    const p = document.createElement("p");
    p.textContent = "All inspected asset URLs stay first-party.";
    empty.append(h, p);
    groups.appendChild(empty);
  } else {
    for (const [cat, names] of byCat) {
      const meta = CATEGORIES[cat] || { label: "Other outside addresses", watches: false };
      const g = document.createElement("div");
      g.className = "group" + (meta.watches ? " watches" : "");
      const h = document.createElement("h3");
      h.textContent = meta.label + " (" + names.length + ")";
      const p = document.createElement("p");
      p.textContent = names.join(", ");
      g.append(h, p);
      groups.appendChild(g);
    }
  }
  status.textContent = "Analyzed " + r.site + " locally (" + r.knownCount + " known services, " + r.watcherCount + " visitor-watching).";
}

document.addEventListener("DOMContentLoaded", () => {
  const siteIn = document.getElementById("site-in");
  const htmlIn = document.getElementById("html-in");

  function loadSample(key) {
    const s = SAMPLES[key];
    if (!s) return;
    siteIn.value = s.site;
    htmlIn.value = s.html;
    render(s.site, s.html);
  }

  document.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.addEventListener("click", () => loadSample(btn.getAttribute("data-sample")));
  });

  document.getElementById("inspect-form").addEventListener("submit", (e) => {
    e.preventDefault();
    render(siteIn.value, htmlIn.value);
  });

  document.getElementById("btn-copy-json").addEventListener("click", () => {
    const status = document.getElementById("status");
    if (!lastResult) {
      status.textContent = "Analyze a page first.";
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(JSON.stringify(lastResult, null, 2))
        .then(() => { status.textContent = "Snapshot JSON copied."; })
        .catch(() => { status.textContent = "Copy blocked by browser permissions."; });
    } else {
      status.textContent = "Clipboard API not available in this browser.";
    }
  });

  document.getElementById("btn-download-json").addEventListener("click", () => {
    const status = document.getElementById("status");
    if (!lastResult) {
      status.textContent = "Analyze a page first.";
      return;
    }
    const safeDomain = String(lastResult.site || "snapshot").replace(/[^a-z0-9.-]/gi, "_");
    const blob = new Blob([JSON.stringify(lastResult, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ride-along-" + safeDomain + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    status.textContent = "Downloaded ride-along-" + safeDomain + ".json.";
  });

  loadSample("publisher");
});
