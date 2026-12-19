/** Clean imported tour-operator vault rows into one desk directory. */

export type AgentDirectoryRow = {
  id: string;
  name: string;
  code: string;
  creditLimit?: number;
  active?: boolean;
};

const JUNK_NAME =
  /\b\d+\s*pax\b|\bwalk[-\s]?in\b|^agent$|^direct$|^ota$|^n\/?a$/i;

export function cleanAgentDisplayName(raw: string | null | undefined): string {
  let name = String(raw ?? "").trim();
  if (!name) return "";
  name = name.replace(/^agent\s*:\s*/i, "");
  name = name.replace(/^agent\s+name\s*:\s*/i, "");
  const tagged = name.match(/^(.*)\(\s*agent\s*name\s*:\s*([^)]+)\s*\)\s*$/i);
  if (tagged) {
    const outer = tagged[1]!.trim();
    const inner = tagged[2]!.trim();
    name = outer || inner;
  }
  return name.replace(/\s+/g, " ").trim();
}

export function isOpaqueAgentCode(code: string | null | undefined): boolean {
  const c = String(code ?? "").trim();
  if (!c) return true;
  if (/^A-[0-9a-f]{6,}$/i.test(c)) return true;
  if (/^A-[A-Z0-9]{1,3}$/i.test(c)) return true;
  return false;
}

export function isJunkAgentName(raw: string | null | undefined): boolean {
  const name = cleanAgentDisplayName(raw);
  if (!name) return true;
  if (JUNK_NAME.test(name)) return true;
  if (/^[.\-_/]+$/.test(name)) return true;
  return false;
}

export function agencyDirectoryKey(raw: string | null | undefined): string {
  return cleanAgentDisplayName(raw)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bholidays\b/g, "holiday")
    .replace(/\b(pvt|ltd|private|limited|llc|inc|co)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function directoryScore(row: AgentDirectoryRow): number {
  const name = cleanAgentDisplayName(row.name);
  let score = 0;
  if (!isOpaqueAgentCode(row.code)) score += 100;
  if ((row.creditLimit ?? 0) > 0) score += 40;
  if (!/^agent\s*:/i.test(row.name.trim())) score += 20;
  if (row.active !== false) score += 10;
  if (name === row.name.trim()) score += 5;
  score += Math.min(20, Math.round((row.creditLimit ?? 0) / 50000));
  return score;
}

export function formatAgentPickerLabel(row: {
  name: string;
  code: string;
}): string {
  const name = cleanAgentDisplayName(row.name) || row.name.trim();
  const code = row.code.trim();
  if (!code || isOpaqueAgentCode(code) || code.toLowerCase() === name.toLowerCase()) {
    return name;
  }
  return `${name} (${code})`;
}

/** One row per agency. Keeps the strongest vault id for booking / MoU. */
export function properAgentDirectory<T extends AgentDirectoryRow>(
  rows: readonly T[],
): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    if (row.active === false) continue;
    if (isJunkAgentName(row.name)) continue;
    const key = agencyDirectoryKey(row.name);
    if (!key) continue;
    const current = best.get(key);
    if (!current || directoryScore(row) > directoryScore(current)) {
      best.set(key, {
        ...row,
        name: cleanAgentDisplayName(row.name),
      });
    }
  }
  return [...best.values()].sort((a, b) =>
    cleanAgentDisplayName(a.name).localeCompare(cleanAgentDisplayName(b.name)),
  );
}
