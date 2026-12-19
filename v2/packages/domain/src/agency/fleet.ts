/** Agency driver / vehicle pool helpers (M04). */

export type AgencyFleetSortable = {
  preferred: boolean;
  label: string;
  status: string;
};

/** Active preferred first, then label. */
export function sortAgencyFleet<T extends AgencyFleetSortable>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.status !== b.status) {
      if (a.status === "active") return -1;
      if (b.status === "active") return 1;
    }
    if (a.preferred !== b.preferred) return a.preferred ? -1 : 1;
    return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
  });
}
