// Ride Along: plain description of the Mindcase tech stack part of a check result.
// Pure function, no network. The page never calls the Mindcase API itself.

const MAX_ITEMS = 50;
const MAX_NAME = 80;

function cleanName(value) {
  if (typeof value !== "string") return "";
  let out = "";
  for (const ch of value) {
    const c = ch.codePointAt(0);
    if (c < 32 || c === 127) continue;
    out += ch;
    if (out.length >= MAX_NAME) break;
  }
  return out.trim();
}

export function mindcaseView(mindcase) {
  if (mindcase && mindcase.used === true) {
    const list = Array.isArray(mindcase.technologies) ? mindcase.technologies : [];
    const names = [];
    for (const item of list) {
      const name = cleanName(item);
      if (name && !names.includes(name)) names.push(name);
      if (names.length >= MAX_ITEMS) break;
    }
    return {
      state: "used",
      heading: "Mindcase tech stack",
      text: names.length
        ? "The Mindcase tech stack lookup ran for this site and listed these technologies."
        : "The Mindcase tech stack lookup ran for this site and listed no technologies.",
      items: names,
    };
  }
  if (mindcase && mindcase.used === false && mindcase.reason !== "not_configured" && mindcase.status !== undefined) {
    return {
      state: "unavailable",
      heading: "Mindcase tech stack",
      text: "The Mindcase tech stack lookup did not return a result for this check, so no Mindcase technologies are shown.",
      items: [],
    };
  }
  return {
    state: "not_configured",
    heading: "Mindcase tech stack",
    text: "Mindcase is not configured for this check, so no Mindcase tech stack lookup ran.",
    items: [],
  };
}
