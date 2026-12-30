// Ride Along (RA5-01): linear query string scrubbing for Sentry events and breadcrumbs.
// Replaces the earlier regular expression, which could backtrack for a very long time on
// repeated "https://" text. Every scan below moves forward only, so the work is linear in the input length.

function isSpace(ch) {
  return ch === " " || /\s/.test(ch);
}

function isUrlBodyStop(ch) {
  return isSpace(ch) || ch === '"' || ch === "'" || ch === "<" || ch === ">" || ch === "?" || ch === "#";
}

function isQueryStop(ch) {
  return isSpace(ch) || ch === '"' || ch === "'" || ch === "<" || ch === ">" || ch === "#";
}

function isSiteValueStop(ch) {
  return isSpace(ch) || ch === '"' || ch === "'" || ch === "<" || ch === ">" || ch === "&" || ch === "#";
}

// Length of "http://" or "https://" at index i (case insensitive), or 0.
function schemeLength(s, i) {
  const c = s.charCodeAt(i);
  if (c !== 104 && c !== 72) return 0; // h or H
  if (s.slice(i, i + 7).toLowerCase() === "http://") return 7;
  if (s.slice(i, i + 8).toLowerCase() === "https://") return 8;
  return 0;
}

// Same result as the old /(https?:\/\/[^\s"'<>?#]+(?:\/[^\s"'<>?#]*)*)\?[^\s"'<>#]*/gi replace:
// for every http or https address followed by "?", drop the "?" and the query text after it.
export function stripUrlQueries(value) {
  const s = value;
  const n = s.length;
  let out = "";
  let copied = 0;
  let i = 0;
  while (i < n) {
    const scheme = schemeLength(s, i);
    if (!scheme) { i++; continue; }
    let j = i + scheme;
    const bodyStart = j;
    while (j < n && !isUrlBodyStop(s[j])) j++;
    if (j === bodyStart) { i++; continue; }
    if (j < n && s[j] === "?") {
      let k = j + 1;
      while (k < n && !isQueryStop(s[k])) k++;
      out += s.slice(copied, j);
      copied = k;
      i = k;
    } else {
      i = j;
    }
  }
  return copied === 0 ? s : out + s.slice(copied);
}

// Same result as the old /([?&]site=)[^\s"'<>&#]*/gi replace: keep "?site=" or "&site=", drop the value.
export function stripSiteValues(value) {
  const s = value;
  const n = s.length;
  let out = "";
  let copied = 0;
  let i = 0;
  while (i < n) {
    const ch = s[i];
    if ((ch === "?" || ch === "&") && s.slice(i + 1, i + 6).toLowerCase() === "site=") {
      let k = i + 6;
      while (k < n && !isSiteValueStop(s[k])) k++;
      out += s.slice(copied, i + 6);
      copied = k;
      i = k;
    } else {
      i++;
    }
  }
  return copied === 0 ? s : out + s.slice(copied);
}

export function scrubString(value) {
  return stripSiteValues(stripUrlQueries(value));
}

export function scrubQueryStrings(value, depth) {
  if (depth > 8 || value == null) return value;
  if (typeof value === "string") return scrubString(value);
  if (Array.isArray(value)) return value.map((item) => scrubQueryStrings(item, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value)) out[key] = scrubQueryStrings(value[key], depth + 1);
    return out;
  }
  return value;
}
