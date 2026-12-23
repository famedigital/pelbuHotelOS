import { agencyDirectoryKey, cleanAgentDisplayName } from "@hos-v2/domain";

export type FastBookProfileId = "agent" | "walk_in" | "corporate";

/** Agent is the desk default; an explicit walk-in / direct / OTA prefill still wins. */
export function fastBookProfileFor(source: string | null | undefined): FastBookProfileId {
  if (source === "walk_in") return "walk_in";
  if (source === "direct" || source === "ota") return "corporate";
  return "agent";
}

export type PickerAgent = { id: string; name: string; code: string; rateCardId: string };

/**
 * Agents matching the typed text (name, code, or loose agency key), best first:
 * prefix matches before substring matches. Empty query lists everyone.
 */
export function filterPickerAgents<T extends PickerAgent>(agents: readonly T[], query: string, limit = 12): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return agents.slice(0, limit);
  const key = agencyDirectoryKey(query);
  const scored: { a: T; score: number }[] = [];
  for (const a of agents) {
    const name = cleanAgentDisplayName(a.name).toLowerCase();
    const code = a.code.trim().toLowerCase();
    let score = -1;
    if (name.startsWith(q) || code === q) score = 0;
    else if (name.split(/\s+/).some((w) => w.startsWith(q))) score = 1;
    else if (name.includes(q) || code.includes(q)) score = 2;
    else if (key && agencyDirectoryKey(a.name).includes(key)) score = 3;
    if (score >= 0) scored.push({ a, score });
  }
  return scored
    .sort((x, y) => x.score - y.score || x.a.name.localeCompare(y.a.name))
    .slice(0, limit)
    .map((s) => s.a);
}

/** True when the typed name already is an agent at this hotel (same agency key), so "Add new" would duplicate. */
export function exactAgentMatch<T extends PickerAgent>(agents: readonly T[], query: string): T | null {
  const key = agencyDirectoryKey(query);
  if (!key) return null;
  return agents.find((a) => agencyDirectoryKey(a.name) === key) ?? null;
}

/** Short unique card code for a new agent-specific rate card, e.g. "Druk Asia Tours" → "DRUKASIA". */
export function agentCardCode(agencyName: string, taken: readonly string[]): string {
  const words = cleanAgentDisplayName(agencyName)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["TOURS", "TOUR", "TRAVELS", "TRAVEL", "PVT", "LTD", "AND", "THE", "OF"].includes(w));
  const base = (words.slice(0, 2).join("") || "AGENT").slice(0, 10);
  const used = new Set(taken.map((c) => c.toUpperCase()));
  if (!used.has(base)) return base;
  for (let i = 2; i < 100; i += 1) {
    const next = `${base.slice(0, 8)}${i}`;
    if (!used.has(next)) return next;
  }
  return `${base.slice(0, 6)}${Date.now().toString(36).slice(-4).toUpperCase()}`;
}
