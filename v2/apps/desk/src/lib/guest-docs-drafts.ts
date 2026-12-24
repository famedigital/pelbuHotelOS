export type GuestDocsRowDraft = {
  stayId: string;
  guestName: string;
  passportOrCid: string;
  nationality: string;
  companionName: string;
  companionPassportOrCid: string;
  companionNationality: string;
};

export type GuestDocsStayFields = {
  id: string;
  guestName: string;
  passportOrCid?: string | null;
  nationality?: string | null;
  companions?: Array<{
    name?: string;
    passportOrCid?: string;
    nationality?: string;
  }>;
};

function deferredPartyId(passportOrCid: string | null | undefined): boolean {
  const raw = (passportOrCid ?? "").trim();
  return (
    /^PARTY:/i.test(raw) ||
    /^PARTY-PENDING/i.test(raw) ||
    /^pending$/i.test(raw)
  );
}

export function guestDocsDraftFromStay(
  stay: GuestDocsStayFields,
): GuestDocsRowDraft {
  return {
    stayId: stay.id,
    guestName: stay.guestName,
    passportOrCid: deferredPartyId(stay.passportOrCid)
      ? ""
      : (stay.passportOrCid ?? ""),
    nationality: stay.nationality ?? "",
    companionName: stay.companions?.[0]?.name ?? "",
    companionPassportOrCid: stay.companions?.[0]?.passportOrCid ?? "",
    companionNationality: stay.companions?.[0]?.nationality ?? "",
  };
}

function sameDraft(a: GuestDocsRowDraft, b: GuestDocsRowDraft): boolean {
  return (
    a.stayId === b.stayId &&
    a.guestName === b.guestName &&
    a.passportOrCid === b.passportOrCid &&
    a.nationality === b.nationality &&
    a.companionName === b.companionName &&
    a.companionPassportOrCid === b.companionPassportOrCid &&
    a.companionNationality === b.companionNationality
  );
}

/** Keep in-progress typing when live hydrate rewrites the stay. */
export function mergeGuestDocsDrafts(
  prev: GuestDocsRowDraft[],
  stays: GuestDocsStayFields[],
  lastLive: GuestDocsRowDraft[],
): GuestDocsRowDraft[] {
  const prevById = new Map(prev.map((row) => [row.stayId, row]));
  const liveById = new Map(lastLive.map((row) => [row.stayId, row]));
  return stays.map((stay) => {
    const live = guestDocsDraftFromStay(stay);
    const draft = prevById.get(stay.id);
    const baseline = liveById.get(stay.id);
    if (!draft) return live;
    if (!baseline || sameDraft(draft, baseline)) return live;
    return draft;
  });
}

export function guestDocsStayIdsKey(stays: GuestDocsStayFields[]): string {
  return stays.map((s) => s.id).join("|");
}
