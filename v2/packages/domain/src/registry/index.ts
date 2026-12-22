/**
 * National partner registry (agents, guides, drivers, vehicles) shared by every tenant hotel.
 * Innora superadmin owns verification; hotels may submit and adopt profiles.
 */

export const REGISTRY_KINDS = ["agent", "guide", "driver", "vehicle"] as const;
export type RegistryKind = (typeof REGISTRY_KINDS)[number];

export const REGISTRY_STATUSES = [
  "listed",
  "submitted",
  "verified",
  "rejected",
  "suspended",
  "merged",
] as const;
export type RegistryStatus = (typeof REGISTRY_STATUSES)[number];

export const AGENT_MARKETS = ["bhutan", "jaigaon", "india"] as const;
export type AgentMarket = (typeof AGENT_MARKETS)[number];

export const VEHICLE_TYPES = ["suv", "sedan", "hiace", "coaster", "bus", "other"] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export type RegistryBadge = {
  tone: "verified" | "unverified" | "blocked";
  label: string;
};

/** Desk/public badge. Only superadmin-verified profiles earn the Verified badge. */
export function registryBadge(status: RegistryStatus): RegistryBadge {
  switch (status) {
    case "verified":
      return { tone: "verified", label: "Verified" };
    case "listed":
      return { tone: "unverified", label: "Listed" };
    case "submitted":
      return { tone: "unverified", label: "Unverified" };
    case "rejected":
      return { tone: "blocked", label: "Rejected" };
    case "suspended":
      return { tone: "blocked", label: "Suspended" };
    case "merged":
      return { tone: "blocked", label: "Merged" };
  }
}

/** Hotels may pick these for new bookings / stays. */
export function registryBookable(status: RegistryStatus): boolean {
  return status === "listed" || status === "submitted" || status === "verified";
}

export type RegistryAction = "verify" | "reject" | "suspend" | "reinstate" | "merge";

const TRANSITIONS: Record<RegistryAction, { from: readonly RegistryStatus[]; to: RegistryStatus }> = {
  verify: { from: ["listed", "submitted", "rejected", "suspended"], to: "verified" },
  reject: { from: ["listed", "submitted"], to: "rejected" },
  suspend: { from: ["listed", "submitted", "verified"], to: "suspended" },
  reinstate: { from: ["rejected", "suspended"], to: "submitted" },
  merge: { from: ["listed", "submitted", "rejected", "suspended", "verified"], to: "merged" },
};

export type TransitionResult =
  | { ok: true; to: RegistryStatus }
  | { ok: false; error: string };

export function registryTransition(from: RegistryStatus, action: RegistryAction): TransitionResult {
  const rule = TRANSITIONS[action];
  if (!rule.from.includes(from)) {
    return { ok: false, error: `Cannot ${action} a ${from} profile` };
  }
  return { ok: true, to: rule.to };
}

export type VerifyReadiness = { ok: true } | { ok: false; missing: string[] };

export type RegistryProfileFacts = {
  kind: RegistryKind;
  displayName: string;
  licenseNo?: string | null;
  plate?: string | null;
  phone?: string | null;
  email?: string | null;
  hasPhoto: boolean;
  hasLicenseDoc: boolean;
};

/**
 * A Verified badge means a full profile: name, contact, licence/plate, and evidence on file.
 * Agents need a licence doc (TCB/trade licence); people need a photo; vehicles need RSTA/plate proof.
 */
export function registryVerifyReadiness(p: RegistryProfileFacts): VerifyReadiness {
  const missing: string[] = [];
  if (!p.displayName.trim()) missing.push("name");
  if (!(p.phone ?? "").trim() && !(p.email ?? "").trim()) missing.push("phone or email");
  if (p.kind === "vehicle") {
    if (!(p.plate ?? "").trim()) missing.push("plate");
  } else if (!(p.licenseNo ?? "").trim()) {
    missing.push(p.kind === "agent" ? "trade licence no" : "licence no");
  }
  if ((p.kind === "guide" || p.kind === "driver") && !p.hasPhoto) missing.push("photo");
  if (!p.hasLicenseDoc) missing.push(p.kind === "vehicle" ? "RSTA / blue book document" : "licence document");
  return missing.length ? { ok: false, missing } : { ok: true };
}

const COMPANY_SUFFIX =
  /(privatelimited|pvtltd|pvt|ltd|llp|inc|co|company|toursandtreks|toursandtravels|tourandtravels|travelsandtours|travels|travel|tours|tour|treks|holidays|adventures?)+$/;

/** Company / person name key for duplicate matching. */
export function normalizeRegistryName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
  const stripped = base.replace(COMPANY_SUFFIX, "");
  return stripped.length >= 3 ? stripped : base;
}

/** Last 8 digits — tolerates +975 / +91 prefixes and spacing. */
export function normalizeRegistryPhone(phone: string | null | undefined): string {
  const first = String(phone ?? "").split(/[/,;]/)[0] ?? "";
  const digits = first.replace(/\D/g, "");
  return digits.length >= 8 ? digits.slice(-8) : "";
}

export function normalizeRegistryEmail(email: string | null | undefined): string {
  const e = String(email ?? "").trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : "";
}

/** Licence / TCR / plate key: uppercase alphanumerics only (BP-1-A1234 ≡ bp1a1234). */
export function normalizeRegistryCode(code: string | null | undefined): string {
  return String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export type RegistryCandidate = {
  kind: RegistryKind;
  displayName: string;
  licenseNo?: string | null;
  plate?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type RegistryExisting = RegistryCandidate & {
  id: string;
  status: RegistryStatus;
};

export type DuplicateMatch = {
  id: string;
  status: RegistryStatus;
  reason: "licence" | "plate" | "email" | "phone" | "name";
  /** Strong = same licence/plate/email: reuse instead of creating. Weak = review hint. */
  strength: "strong" | "weak";
};

/**
 * Find registry rows that are the same real-world partner.
 * Merged rows never match (their survivor does).
 */
export function findRegistryDuplicates(
  candidate: RegistryCandidate,
  existing: readonly RegistryExisting[],
): DuplicateMatch[] {
  const lic = normalizeRegistryCode(candidate.licenseNo);
  const plate = normalizeRegistryCode(candidate.plate);
  const email = normalizeRegistryEmail(candidate.email);
  const phone = normalizeRegistryPhone(candidate.phone);
  const name = normalizeRegistryName(candidate.displayName);
  const out: DuplicateMatch[] = [];
  for (const row of existing) {
    if (row.kind !== candidate.kind || row.status === "merged") continue;
    let match: DuplicateMatch | null = null;
    if (lic && lic === normalizeRegistryCode(row.licenseNo)) {
      match = { id: row.id, status: row.status, reason: "licence", strength: "strong" };
    } else if (candidate.kind === "vehicle" && plate && plate === normalizeRegistryCode(row.plate)) {
      match = { id: row.id, status: row.status, reason: "plate", strength: "strong" };
    } else if (email && email === normalizeRegistryEmail(row.email)) {
      match = { id: row.id, status: row.status, reason: "email", strength: "strong" };
    } else if (phone && phone === normalizeRegistryPhone(row.phone)) {
      match = { id: row.id, status: row.status, reason: "phone", strength: "weak" };
    } else if (name && name === normalizeRegistryName(row.displayName)) {
      match = { id: row.id, status: row.status, reason: "name", strength: "weak" };
    }
    if (match) out.push(match);
  }
  const rank = (m: DuplicateMatch) =>
    (m.strength === "strong" ? 0 : 10) + (m.status === "verified" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}

export type RegistryFieldError = { field: string; message: string };

/** Kind-specific required fields for a hotel submission. */
export function validateRegistrySubmission(c: RegistryCandidate): RegistryFieldError[] {
  const errors: RegistryFieldError[] = [];
  if (c.displayName.trim().length < 2) errors.push({ field: "displayName", message: "Name is required" });
  if (c.kind === "vehicle" && !normalizeRegistryCode(c.plate)) {
    errors.push({ field: "plate", message: "Plate number is required" });
  }
  if ((c.kind === "guide" || c.kind === "driver") && !normalizeRegistryCode(c.licenseNo)) {
    errors.push({
      field: "licenseNo",
      message: c.kind === "guide" ? "TCB guide licence no is required" : "Driving licence no is required",
    });
  }
  if (c.email && !normalizeRegistryEmail(c.email)) {
    errors.push({ field: "email", message: "Email looks invalid" });
  }
  return errors;
}

export function isRegistryKind(v: string): v is RegistryKind {
  return (REGISTRY_KINDS as readonly string[]).includes(v);
}

export function isRegistryStatus(v: string): v is RegistryStatus {
  return (REGISTRY_STATUSES as readonly string[]).includes(v);
}
