/** Agency guide pool helpers (M03). */

export type AgencyGuideSortable = {
  preferred: boolean;
  fullName: string;
  status: string;
};

/** Active preferred first, then name. */
export function sortAgencyGuides<T extends AgencyGuideSortable>(guides: T[]): T[] {
  return [...guides].sort((a, b) => {
    if (a.status !== b.status) {
      if (a.status === "active") return -1;
      if (b.status === "active") return 1;
    }
    if (a.preferred !== b.preferred) return a.preferred ? -1 : 1;
    return a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" });
  });
}
