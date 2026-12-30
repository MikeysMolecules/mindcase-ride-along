// Ride Along: deterministic analysis of the outside services a web page loads.
// Pure functions, no network. Used by the browser page, the local server, the Worker and the tests.

export const CATEGORIES = {
  ads: { label: "Advertising", watches: true, plain: "Ad networks that can follow visitors across sites." },
  analytics: { label: "Visit tracking", watches: true, plain: "Tools that record what visitors do on the page." },
  replay: { label: "Session recording", watches: true, plain: "Tools that can record clicks, scrolling and typing." },
  social: { label: "Social network pixels", watches: true, plain: "Social networks that learn a visit happened." },
  tagmanager: { label: "Tag manager", watches: true, plain: "A loader that can add more outside services after the page opens." },
  testing: { label: "Behavior testing", watches: true, plain: "Tools that test page versions and track reactions." },
  support: { label: "Chat and support", watches: false, plain: "Chat and help widgets." },
  consent: { label: "Cookie consent", watches: false, plain: "Cookie banners and consent managers." },
  payments: { label: "Payments and paywall", watches: false, plain: "Checkout, payment and paywall services." },
  video: { label: "Embedded video", watches: false, plain: "Video players hosted elsewhere." },
  fonts: { label: "Fonts and media libraries", watches: false, plain: "Fonts, icons and media files served by others." },
  hosting: { label: "Hosting and delivery", watches: false, plain: "Networks that deliver the site's files." },
  security: { label: "Security and bot checks", watches: false, plain: "Bot checks and security services." },
  other: { label: "Other outside services", watches: false, plain: "Outside addresses not in our known list." },
};

// [pattern, service name, category]. Pattern matches the host or a URL fragment.
const HOST_RULES = [
  ["googletagmanager.com/gtag/js", "Google Analytics", "analytics"],
  ["googletagmanager.com", "Google Tag Manager", "tagmanager"],
  ["google-analytics.com", "Google Analytics", "analytics"],
  ["cloudflareinsights.com", "Cloudflare Web Analytics", "analytics"],
  ["analytics.google.com", "Google Analytics", "analytics"],
  ["doubleclick.net", "Google advertising (DoubleClick)", "ads"],
  ["googlesyndication.com", "Google Ads", "ads"],
  ["googleadservices.com", "Google Ads", "ads"],
  ["adservice.google.", "Google Ads", "ads"],
  ["connect.facebook.net", "Meta pixel", "social"],
  ["facebook.com/tr", "Meta pixel", "social"],
  ["analytics.tiktok.com", "TikTok pixel", "social"],
  ["tiktok.com/i18n/pixel", "TikTok pixel", "social"],
  ["snap.licdn.com", "LinkedIn Insight", "social"],
  ["px.ads.linkedin.com", "LinkedIn Insight", "social"],
  ["sc-static.net", "Snap pixel", "social"],
  ["tr.snapchat.com", "Snap pixel", "social"],
  ["ct.pinterest.com", "Pinterest tag", "social"],
  ["s.pinimg.com/ct", "Pinterest tag", "social"],
  ["static.ads-twitter.com", "X pixel", "social"],
  ["analytics.twitter.com", "X pixel", "social"],
  ["t.co/i/adsct", "X pixel", "social"],
  ["bat.bing.com", "Microsoft Advertising", "ads"],
  ["clarity.ms", "Microsoft Clarity", "replay"],
  ["hotjar.com", "Hotjar", "replay"],
  ["hotjar.io", "Hotjar", "replay"],
  ["fullstory.com", "FullStory", "replay"],
  ["mouseflow.com", "Mouseflow", "replay"],
  ["luckyorange.com", "Lucky Orange", "replay"],
  ["inspectlet.com", "Inspectlet", "replay"],
  ["logrocket.com", "LogRocket", "replay"],
  ["logrocket.io", "LogRocket", "replay"],
  ["smartlook.com", "Smartlook", "replay"],
  ["crazyegg.com", "Crazy Egg", "replay"],
  ["segment.com", "Segment", "analytics"],
  ["segment.io", "Segment", "analytics"],
  ["mixpanel.com", "Mixpanel", "analytics"],
  ["amplitude.com", "Amplitude", "analytics"],
  ["heapanalytics.com", "Heap", "analytics"],
  ["hs-analytics.net", "HubSpot tracking", "analytics"],
  ["hs-scripts.com", "HubSpot tracking", "analytics"],
  ["hscollectedforms.net", "HubSpot forms", "analytics"],
  ["plausible.io", "Plausible", "analytics"],
  ["matomo", "Matomo", "analytics"],
  ["chartbeat.com", "Chartbeat", "analytics"],
  ["chartbeat.net", "Chartbeat", "analytics"],
  ["parsely.com", "Parse.ly", "analytics"],
  ["permutive.com", "Permutive", "ads"],
  ["scorecardresearch.com", "Comscore", "analytics"],
  ["quantserve.com", "Quantcast", "analytics"],
  ["quantcount.com", "Quantcast", "analytics"],
  ["newrelic.com", "New Relic", "analytics"],
  ["nr-data.net", "New Relic", "analytics"],
  ["criteo.com", "Criteo", "ads"],
  ["criteo.net", "Criteo", "ads"],
  ["taboola.com", "Taboola", "ads"],
  ["outbrain.com", "Outbrain", "ads"],
  ["adnxs.com", "Xandr ads", "ads"],
  ["adsrvr.org", "The Trade Desk", "ads"],
  ["rubiconproject.com", "Magnite ads", "ads"],
  ["pubmatic.com", "PubMatic", "ads"],
  ["openx.net", "OpenX", "ads"],
  ["amazon-adsystem.com", "Amazon Ads", "ads"],
  ["adsafeprotected.com", "Integral Ad Science", "ads"],
  ["moatads.com", "Oracle Moat", "ads"],
  ["optimizely.com", "Optimizely", "testing"],
  ["vwo.com", "VWO", "testing"],
  ["visualwebsiteoptimizer.com", "VWO", "testing"],
  ["intercom.io", "Intercom", "support"],
  ["intercomcdn.com", "Intercom", "support"],
  ["zdassets.com", "Zendesk", "support"],
  ["zendesk.com", "Zendesk", "support"],
  ["tawk.to", "Tawk.to", "support"],
  ["drift.com", "Drift", "support"],
  ["crisp.chat", "Crisp", "support"],
  ["livechatinc.com", "LiveChat", "support"],
  ["onetrust.com", "OneTrust", "consent"],
  ["cookielaw.org", "OneTrust", "consent"],
  ["cookiebot.com", "Cookiebot", "consent"],
  ["trustarc.com", "TrustArc", "consent"],
  ["tinypass.com", "Piano paywall", "payments"],
  ["piano.io", "Piano", "payments"],
  ["js.stripe.com", "Stripe", "payments"],
  ["paypal.com", "PayPal", "payments"],
  ["paypalobjects.com", "PayPal", "payments"],
  ["youtube.com/embed", "YouTube embed", "video"],
  ["youtube-nocookie.com", "YouTube embed", "video"],
  ["player.vimeo.com", "Vimeo embed", "video"],
  ["fonts.googleapis.com", "Google Fonts", "fonts"],
  ["fonts.gstatic.com", "Google Fonts", "fonts"],
  ["use.typekit.net", "Adobe Fonts", "fonts"],
  ["use.fontawesome.com", "Font Awesome", "fonts"],
  ["challenges.cloudflare.com", "Cloudflare bot check", "security"],
  ["recaptcha", "Google reCAPTCHA", "security"],
  ["hcaptcha.com", "hCaptcha", "security"],
  ["captcha-delivery.com", "DataDome bot check", "security"],
  ["cloudfront.net", "Amazon CloudFront", "hosting"],
  ["akamaized.net", "Akamai", "hosting"],
  ["akamaihd.net", "Akamai", "hosting"],
  ["fastly.net", "Fastly", "hosting"],
  ["jsdelivr.net", "jsDelivr", "hosting"],
  ["unpkg.com", "unpkg", "hosting"],
  ["cdnjs.cloudflare.com", "cdnjs", "hosting"],
];

// Inline code signatures: [regex, service name, category]. Kept specific to avoid word matches.
const INLINE_RULES = [
  [/googletagmanager\.com\/gtm\.js|['"]gtm\.js['"]|GTM-[A-Z0-9]{4,}/, "Google Tag Manager", "tagmanager"],
  [/googletagmanager\.com\/gtag\/js|\bgtag\(\s*['"]config['"]/, "Google tag (gtag)", "analytics"],
  [/google-analytics\.com\/(analytics|ga)\.js|\bga\(\s*['"]create['"]/, "Google Analytics", "analytics"],
  [/connect\.facebook\.net|\bfbq\(\s*['"]init['"]/, "Meta pixel", "social"],
  [/analytics\.tiktok\.com|\bttq\.load\(/, "TikTok pixel", "social"],
  [/snap\.licdn\.com|_linkedin_partner_id/, "LinkedIn Insight", "social"],
  [/static\.hotjar\.com|\bhj\(\s*['"]init['"]|hjid\s*:/, "Hotjar", "replay"],
  [/clarity\.ms\/tag/, "Microsoft Clarity", "replay"],
  [/cdn\.segment\.com|analytics\.load\(/, "Segment", "analytics"],
  [/static\.cloudflareinsights\.com/, "Cloudflare Web Analytics", "analytics"],
  [/sc-static\.net\/scevent/, "Snap pixel", "social"],
  [/s\.pinimg\.com\/ct\/core\.js|\bpintrk\(/, "Pinterest tag", "social"],
  [/static\.ads-twitter\.com|\btwq\(/, "X pixel", "social"],
  [/bat\.bing\.com/, "Microsoft Advertising", "ads"],
];

// Same organization under another domain name.
const SIBLING_DOMAINS = { "wikipedia.org": ["wikimedia.org"], "wiktionary.org": ["wikimedia.org"], "wikimedia.org": ["wikipedia.org"] };

const TWO_PART_SUFFIXES = new Set(["co.uk","org.uk","ac.uk","gov.uk","me.uk","com.au","net.au","org.au","co.nz","co.jp","co.in","com.br","com.mx","co.za","com.sg","com.tr"]);

export function registrableDomain(host) {
  const h = String(host || "").toLowerCase().replace(/\.$/, "");
  const parts = h.split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const lastTwo = parts.slice(-2).join(".");
  if (TWO_PART_SUFFIXES.has(lastTwo)) return parts.slice(-3).join(".");
  return lastTwo;
}

function label(domain) {
  return domain.split(".")[0] || domain;
}

// Same site, its subdomains, or a sibling domain that carries the site's own name
// (for example bbci.co.uk for bbc.com, shopifycdn.com for shopify.com).
export function isFirstParty(host, siteDomain) {
  const h = String(host || "").toLowerCase();
  if (!h) return true;
  if (h === siteDomain || h.endsWith("." + siteDomain)) return true;
  const rd = registrableDomain(h);
  if ((SIBLING_DOMAINS[siteDomain] || []).includes(rd)) return true;
  const a = label(rd);
  const b = label(siteDomain);
  if (a === b) return true;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return short.length >= 3 && long.startsWith(short);
}

export function normalizeSite(input) {
  let s = String(input || "").trim().toLowerCase();
  if (!s) return { ok: false, error: "Type a website address first." };
  if (s.length > 300) return { ok: false, error: "That address is too long." };
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = "https://" + s;
  let u;
  try { u = new URL(s); } catch { return { ok: false, error: "That does not look like a website address." }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "Only web addresses starting with http or https can be checked." };
  if (u.username || u.password) return { ok: false, error: "Remove the sign in details from the address." };
  const host = u.hostname.replace(/\.$/, "");
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return { ok: false, error: "Type a website name, like example.com." };
  if (!/^[a-z0-9.-]+$/.test(host)) return { ok: false, error: "That website name has characters we cannot check." };
  if (/\.(local|localhost|internal|lan|home|test|invalid|example)$/.test(host) || host === "localhost") return { ok: false, error: "Only public websites can be checked." };
  return { ok: true, host, domain: registrableDomain(host) };
}

function hostOf(raw, base) {
  let u = String(raw || "").trim().replace(/^["']|["']$/g, "");
  if (!u || u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("javascript:") || u.startsWith("#") || u.startsWith("mailto:")) return null;
  if (u.startsWith("//")) u = "https:" + u;
  try {
    const parsed = new URL(u, base);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return { host: parsed.hostname.toLowerCase(), url: parsed.href.toLowerCase() };
  } catch { return null; }
}

// Resource loads only: scripts, styles, frames, images, media, preloads. Plain links are not loads.
// RA-01: linear cursor scan (indexOf) instead of /<(script|img|...)\b([^>]*)>/gi, so repeated unclosed
// tags cannot cause quadratic backtracking. Same matches as the old regex on well formed pages.
const LOAD_TAGS = new Set(["script", "img", "iframe", "source", "video", "audio", "embed", "track", "input", "link"]);
const WORD_CHAR = /[A-Za-z0-9_]/;

export function extractLoads(html, base) {
  const out = [];
  const src = String(html || "");
  const lower = src.toLowerCase();
  let pos = 0;
  let gt = lower.indexOf(">");
  while (pos < src.length) {
    const lt = lower.indexOf("<", pos);
    if (lt === -1) break;
    // No ">" after this "<": no tag can close from here on, so stop (the old regex found nothing more either).
    while (gt !== -1 && gt <= lt) gt = lower.indexOf(">", gt + 1);
    if (gt === -1) break;
    let matched = false;
    let nameEnd = lt + 1;
    while (nameEnd < gt && WORD_CHAR.test(lower[nameEnd])) nameEnd++;
    const tag = lower.slice(lt + 1, nameEnd);
    // \b after the tag name: the next character must not be a word character.
    if (LOAD_TAGS.has(tag) && nameEnd > lt + 1 && (nameEnd >= src.length || !WORD_CHAR.test(src[nameEnd]))) {
      matched = true;
      const attrs = src.slice(nameEnd, gt);
      let skip = false;
      if (tag === "link") {
        const rel = (/\brel\s*=\s*["']?([^"'>\s]+(?:\s+[^"'>]+)*)/i.exec(attrs) || [])[1] || "";
        if (!/stylesheet|preload|modulepreload|preconnect|dns-prefetch|icon/i.test(rel)) skip = true;
      }
      if (tag === "input" && !/type\s*=\s*["']?image/i.test(attrs)) skip = true;
      if (!skip) {
        for (const a of attrs.matchAll(/\b(?:src|data-src|href|poster)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)) {
          const h = hostOf(a[1], base);
          if (h) out.push(h);
        }
        const srcset = /\bsrcset\s*=\s*("[^"]*"|'[^']*')/i.exec(attrs);
        if (srcset) {
          for (const part of srcset[1].slice(1, -1).split(",")) {
            const h = hostOf(part.trim().split(/\s+/)[0], base);
            if (h) out.push(h);
          }
        }
      }
    }
    pos = matched ? gt + 1 : lt + 1;
  }
  // RA2-01: linear indexOf scan for CSS url(...) instead of /url\(\s*(["']?[^)"']+["']?)\s*\)/gi,
  // which was quadratic on repeated unclosed "url(". Same captures as the old regex.
  {
    // Case-insensitive search on the original string, so characters whose lowercase form is longer (for example U+0130) cannot shift positions.
    const urlOpenRe = /url\(/gi;
    const isSpace = (ch) => ch !== undefined && /\s/.test(ch);
    let pos = 0;
    let close = src.indexOf(")");
    while (pos < src.length) {
      urlOpenRe.lastIndex = pos;
      const openMatch = urlOpenRe.exec(src);
      if (!openMatch) break;
      const open = openMatch.index;
      let i = open + 4;
      while (isSpace(src[i])) i++;
      // No ")" after this "url(": no later url( can close either, so stop.
      while (close !== -1 && close < i) close = src.indexOf(")", close + 1);
      if (close === -1) break;
      const capStart = i;
      if (src[i] === '"' || src[i] === "'") i++;
      const contentStart = i;
      while (i < src.length && src[i] !== ")" && src[i] !== '"' && src[i] !== "'") i++;
      let ok = i > contentStart;
      if (ok && (src[i] === '"' || src[i] === "'")) i++;
      const capEnd = i;
      if (ok) { while (isSpace(src[i])) i++; ok = src[i] === ")"; }
      if (ok) {
        const h = hostOf(src.slice(capStart, capEnd), base);
        if (h) out.push(h);
        pos = i + 1;
      } else {
        pos = open + 1;
      }
    }
  }
  return out;
}

// RA-01: linear scan for inline <script>...</script> blocks, same blocks as the old
// /<script\b([^>]*)>([\s\S]*?)<\/script>/gi regex. If a closing </script> is missing, no later
// opening can form a complete block either, so the scan stops.
function inlineScripts(html) {
  const parts = [];
  const src = String(html || "");
  const lower = src.toLowerCase();
  let pos = 0;
  while (pos < src.length) {
    const open = lower.indexOf("<script", pos);
    if (open === -1) break;
    const nameEnd = open + 7;
    const next = nameEnd < src.length ? src[nameEnd] : "";
    if (next !== "" && WORD_CHAR.test(next)) { pos = open + 1; continue; }
    const gt = lower.indexOf(">", nameEnd);
    if (gt === -1) break;
    const close = lower.indexOf("</script>", gt + 1);
    if (close === -1) break;
    const attrs = src.slice(nameEnd, gt);
    if (!/\bsrc\s*=/i.test(attrs) && !/application\/(ld\+json)/i.test(attrs)) parts.push(src.slice(gt + 1, close));
    pos = close + 9;
  }
  return parts.join("\n");
}

function classifyUrl(url) {
  for (const [pat, name, cat] of HOST_RULES) if (url.includes(pat)) return { name, cat };
  return null;
}

export function analyzeHtml(html, site) {
  const base = "https://" + site.host + "/";
  const loads = extractLoads(html, base);
  const services = new Map();
  const outsideHosts = new Set();
  const add = (name, cat, evidence) => {
    const key = name;
    if (!services.has(key)) services.set(key, { name, category: cat, evidence: new Set() });
    services.get(key).evidence.add(evidence);
  };
  for (const l of loads) {
    if (isFirstParty(l.host, site.domain)) {
      const known = classifyUrl(l.url);
      if (known && !l.host.endsWith(site.domain)) add(known.name, known.cat, l.host);
      continue;
    }
    outsideHosts.add(l.host);
    const known = classifyUrl(l.url) || classifyUrl(l.host + "/");
    if (known) add(known.name, known.cat, l.host);
  }
  const inline = inlineScripts(html);
  for (const [re, name, cat] of INLINE_RULES) if (re.test(inline) || re.test(html)) add(name, cat, "page code");
  // Google tag (gtag) and Google Analytics overlap; keep one name.
  if (services.has("Google tag (gtag)")) {
    if (!services.has("Google Analytics")) services.set("Google Analytics", { name: "Google Analytics", category: "analytics", evidence: new Set() });
    for (const e of services.get("Google tag (gtag)").evidence) services.get("Google Analytics").evidence.add(e);
    services.delete("Google tag (gtag)");
  }
  const knownHosts = new Set();
  for (const s of services.values()) for (const e of s.evidence) knownHosts.add(e);
  const otherHosts = [...outsideHosts].filter((h) => ![...knownHosts].includes(h) && !classifyUrl(h + "/")).sort();
  const list = [...services.values()].map((s) => ({
    name: s.name,
    category: s.category,
    categoryLabel: CATEGORIES[s.category].label,
    watches: CATEGORIES[s.category].watches,
    evidence: [...s.evidence].sort(),
  }));
  const order = Object.keys(CATEGORIES);
  list.sort((a, b) => (b.watches - a.watches) || (order.indexOf(a.category) - order.indexOf(b.category)) || a.name.localeCompare(b.name));
  const watchers = list.filter((s) => s.watches);
  return {
    site: site.domain,
    host: site.host,
    knownServices: list,
    watcherCount: watchers.length,
    knownCount: list.length,
    otherOutsideHosts: otherHosts,
    otherOutsideCount: otherHosts.length,
    outsideAddressCount: outsideHosts.size,
    loadsSeen: loads.length,
    tagManagerPresent: list.some((s) => s.category === "tagmanager"),
  };
}

export function headline(result) {
  const w = result.watcherCount;
  const k = result.knownCount;
  const o = result.otherOutsideCount;
  const svc = (n) => n + " outside " + (n === 1 ? "service" : "services");
  const addr = (n) => n + " other outside " + (n === 1 ? "address" : "addresses");
  if (w > 0) return result.site + " loads " + svc(w) + " that can watch visitors.";
  if (k > 0) return result.site + " loads " + svc(k) + ", and none of them are on our visitor watching list.";
  if (o > 0) return result.site + " loads " + addr(o) + ", and none matched a known visitor tracking service.";
  return result.site + " loaded no outside services in the page code we received.";
}
