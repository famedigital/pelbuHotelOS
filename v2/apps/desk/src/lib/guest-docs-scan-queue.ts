import type { GuestDocsRowDraft } from "./guest-docs-drafts";
import { docsStatusForStay } from "../modules/GuestDocsPanel";

export function stayNeedsIdScan(
  row: GuestDocsRowDraft,
  isDeferredPartyId: (id: string) => boolean,
): boolean {
  return (
    docsStatusForStay({
      passportOrCid: row.passportOrCid,
      guestName: row.guestName,
      isDeferredPartyId,
    }) !== "ok"
  );
}

/** Next room in roster order that still needs a passport / CID. */
export function nextScanTargetStayId(
  drafts: GuestDocsRowDraft[],
  filledStayIds: ReadonlySet<string>,
  isDeferredPartyId: (id: string) => boolean,
): string | null {
  const hit = drafts.find(
    (row) => !filledStayIds.has(row.stayId) && stayNeedsIdScan(row, isDeferredPartyId),
  );
  return hit?.stayId ?? null;
}
