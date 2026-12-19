import { permission, roleAllows } from "../permissions/index.js";

export const NIGHT_AUDIT_CLOSE_ROLES = [
  "GM",
  "owner",
  "property admin",
  "FO manager",
  "night auditor",
] as const;

export function canRunNightAudit(deskRole: string | null | undefined): boolean {
  return roleAllows(String(deskRole ?? ""), permission("night_audit", "run"));
}

export function explainNightAuditFailure(input: {
  error: string;
  deskRole?: string | null;
  hardBlockers?: ReadonlyArray<{ label: string; detail: string }>;
}): { title: string; description: string } {
  const error = input.error.trim() || "night_audit.run failed";
  const role = (input.deskRole ?? "").trim() || "unknown";
  const blockers = input.hardBlockers ?? [];

  if (/forbidden:\s*night_audit\.run/i.test(error) || /cannot close the day/i.test(error)) {
    return {
      title: "This login cannot close the day",
      description: `Signed in as ${role}. Night audit needs ${NIGHT_AUDIT_CLOSE_ROLES.join(", ")}. Front desk and other departments can clear gates, then a manager seals the business date.`,
    };
  }

  if (blockers.length > 0) {
    return {
      title: "Day not closed — hard gates still open",
      description: blockers.map((b) => `${b.label}: ${b.detail}`).join(" · "),
    };
  }

  return {
    title: "Day not closed",
    description: error,
  };
}
