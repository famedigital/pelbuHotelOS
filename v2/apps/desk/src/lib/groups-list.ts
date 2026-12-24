/**
 * Groups workbench — filter / sort for the left-hand tour-group list.
 */

export type GroupSortKey =
  | "created"
  | "name"
  | "date"
  | "amount"
  | "balance"
  | "checkout";

export type GroupListLike = {
  id: string;
  name: string;
  agencyName: string;
  guideName: string;
  code: string;
  status: string;
  checkIn: string;
  checkOut: string;
  masterBalance: number;
  masterFolioCharges: number;
  members: Array<{ createdAt?: string | null }>;
};

export function groupCreatedAt(group: GroupListLike): string {
  const stamps = group.members
    .map((m) => m.createdAt?.trim() ?? "")
    .filter(Boolean)
    .sort();
  return stamps[0] ?? group.checkIn;
}

export function filterAndSortGroups<T extends GroupListLike>(input: {
  groups: T[];
  status: string;
  query: string;
  sort: GroupSortKey;
}): T[] {
  const q = input.query.trim().toLowerCase();
  const list = input.groups.filter((g) => {
    if (input.status !== "all" && g.status !== input.status) return false;
    if (!q) return true;
    return (
      g.name.toLowerCase().includes(q) ||
      g.agencyName.toLowerCase().includes(q) ||
      g.guideName.toLowerCase().includes(q) ||
      g.code.toLowerCase().includes(q)
    );
  });

  return [...list].sort((a, b) => {
    if (input.sort === "created") {
      return groupCreatedAt(b).localeCompare(groupCreatedAt(a)) || a.name.localeCompare(b.name);
    }
    if (input.sort === "name") return a.name.localeCompare(b.name);
    if (input.sort === "amount") {
      return b.masterFolioCharges - a.masterFolioCharges || a.name.localeCompare(b.name);
    }
    if (input.sort === "balance") {
      return b.masterBalance - a.masterBalance || a.name.localeCompare(b.name);
    }
    if (input.sort === "checkout") {
      return a.checkOut.localeCompare(b.checkOut) || a.name.localeCompare(b.name);
    }
    return a.checkIn.localeCompare(b.checkIn) || a.name.localeCompare(b.name);
  });
}
