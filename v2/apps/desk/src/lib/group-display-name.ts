/**
 * Group name is the MAIN label; the agent is only the sub-label.
 * Older groups were saved with the agent's name as their group name — show the lead
 * guest's name as the main title for those until staff rename the group.
 */
export function groupMainName(group: {
  name: string;
  agencyName: string;
  members: ReadonlyArray<{ guestName: string; status: string }>;
}): string {
  const name = group.name.trim();
  const agency = group.agencyName.trim();
  if (!name || name.toLowerCase() !== agency.toLowerCase()) return name;
  const lead = group.members.find(
    (m) => m.status !== "cancelled" && m.status !== "no_show" && m.guestName.trim(),
  );
  return lead ? lead.guestName.trim() : name;
}
