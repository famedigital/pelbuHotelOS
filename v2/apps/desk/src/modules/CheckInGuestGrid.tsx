/**
 * Check-in guest capture — desktop spreadsheet rows, phone stacked cards.
 * StayHub / Today / Reservations / Groups open this instead of toast-only check-in.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, useIsPhone } from "@hos-v2/ui";
import { X } from "lucide-react";
import { assertGuestIdDocument } from "@hos-v2/domain";
import { NationalityCombobox } from "../components/NationalityCombobox";
import { newIdempotencyKey } from "../lib/api";
import {
  groupMembers,
  isDeferredPartyId,
  useFrontOfficeStore,
  type Stay,
} from "../lib/front-office-store";

type RowDraft = {
  stayId: string;
  roomLabel: string;
  guestName: string;
  passportOrCid: string;
  nationality: string;
  phone: string;
  companionName: string;
  companionPassportOrCid: string;
  companionNationality: string;
};

function blankId(raw: string): boolean {
  const id = raw.trim();
  return !id || /^pending$/i.test(id) || isDeferredPartyId(id);
}

export function CheckInGuestGrid() {
  const stayId = useFrontOfficeStore((s) => s.checkInCaptureStayId);
  const close = useFrontOfficeStore((s) => s.closeCheckInCapture);
  const openStay = useFrontOfficeStore((s) => s.openStay);
  const stays = useFrontOfficeStore((s) => s.stays);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const updateStayGuestRoster = useFrontOfficeStore((s) => s.updateStayGuestRoster);
  const updateStayLogistics = useFrontOfficeStore((s) => s.updateStayLogistics);
  const checkIn = useFrontOfficeStore((s) => s.checkIn);
  const checkInGroup = useFrontOfficeStore((s) => s.checkInGroup);
  const isPhone = useIsPhone();

  const stay = stayId ? stays.find((s) => s.id === stayId) ?? null : null;
  const party = useMemo(() => {
    if (!stay) return [] as Stay[];
    if (stay.groupId) {
      const members = groupMembers(stays, stay.groupId).filter((s) =>
        ["confirmed", "held"].includes(s.status),
      );
      return members.length > 0 ? members : [stay];
    }
    return [stay];
  }, [stay, stays]);

  const [leadForAll, setLeadForAll] = useState(true);
  const [rows, setRows] = useState<RowDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [dirtyPin, setDirtyPin] = useState("");
  const [needDirtyPin, setNeedDirtyPin] = useState(false);

  useEffect(() => {
    if (!stay) return;
    setLeadForAll(party.length > 1);
    setTried(false);
    setDirtyPin("");
    setNeedDirtyPin(false);
    setRows(
      party.map((s) => ({
        stayId: s.id,
        roomLabel: s.roomNumber ? `Rm ${s.roomNumber}` : "Unassigned",
        guestName: s.guestName,
        passportOrCid: blankId(s.passportOrCid) ? "" : s.passportOrCid,
        nationality: s.nationality || "",
        phone: s.guestPhone || "",
        companionName: s.companions?.[0]?.name ?? "",
        companionPassportOrCid: s.companions?.[0]?.passportOrCid ?? "",
        companionNationality: s.companions?.[0]?.nationality ?? "",
      })),
    );
  }, [stay?.id, party]);

  if (!stay) return null;

  const group = party.length > 1;
  const visibleRows = group && leadForAll ? rows.slice(0, 1) : rows;

  const patch = (id: string, next: Partial<RowDraft>) => {
    setRows((prev) => prev.map((r) => (r.stayId === id ? { ...r, ...next } : r)));
  };

  const missingRoom = party.some((s) => !s.roomId);
  const leadRow = rows[0];
  const leadIdOk = leadRow ? assertGuestIdDocument(leadRow.passportOrCid).ok : false;
  const eachRoomMissing = !leadForAll && group
    ? rows.some((r) => !assertGuestIdDocument(r.passportOrCid).ok)
    : false;

  const saveRows = async (): Promise<boolean> => {
    const targets = group && leadForAll ? rows.slice(0, 1) : rows;
    for (const row of targets) {
      const saved = await updateStayGuestRoster(row.stayId, {
        guestName: row.guestName.trim(),
        passportOrCid: row.passportOrCid.trim(),
        nationality: row.nationality.trim() || undefined,
        companions: row.companionName.trim()
          ? [
              {
                name: row.companionName.trim(),
                passportOrCid: row.companionPassportOrCid.trim() || undefined,
                nationality: row.companionNationality.trim() || undefined,
              },
            ]
          : [],
      });
      if (!saved.ok) {
        toast.error(saved.error);
        return false;
      }
      if (row.phone.trim()) {
        const phoneRes = await updateStayLogistics(
          [row.stayId],
          { guestPhone: row.phone.trim() },
          newIdempotencyKey(),
        );
        if (!phoneRes.ok) {
          toast.error(phoneRes.error);
          return false;
        }
      }
    }
    if (group && leadForAll && leadRow) {
      for (const peer of rows.slice(1)) {
        const saved = await updateStayGuestRoster(peer.stayId, {
          guestName: peer.guestName.trim() || `${leadRow.guestName} · room`,
        });
        if (!saved.ok) {
          toast.error(saved.error);
          return false;
        }
      }
    }
    return true;
  };

  const submit = async () => {
    setTried(true);
    if (missingRoom) {
      toast.error("Assign a room before check-in");
      return;
    }
    if (group && leadForAll && !leadIdOk) return;
    if ((!group || !leadForAll) && (group ? eachRoomMissing : !leadIdOk)) return;
    setBusy(true);
    try {
      const saved = await saveRows();
      if (!saved) return;
      if (group) {
        const res = await checkInGroup(stay.groupId!, undefined, {
          leadStayId: stay.id,
          dirtyOverridePin: dirtyPin.trim() || undefined,
        });
        if (!res.ok) {
          if (res.code === "DIRTY_PIN_REQUIRED") {
            setNeedDirtyPin(true);
            return;
          }
          toast.error(res.error);
          return;
        }
        toast.success(`Party checked in · ${res.checkedIn}`, {
          description: res.blocked.length ? res.blocked.slice(0, 2).join(" · ") : "Package posted",
        });
      } else {
        const res = await checkIn(stay.id, undefined, {
          dirtyOverridePin: dirtyPin.trim() || undefined,
        });
        if (!res.ok) {
          if (res.code === "DIRTY_PIN_REQUIRED") {
            setNeedDirtyPin(true);
            return;
          }
          toast.error(res.error);
          return;
        }
        const room = stay.roomId ? rooms.find((r) => r.id === stay.roomId) : undefined;
        toast.success(`Checked in · Room ${room?.number ?? stay.roomNumber ?? ""}`);
      }
      close();
      openStay(stay.id);
    } catch (err) {
      console.error("[check-in-grid] failed", err);
      toast.error(err instanceof Error ? err.message : "Check-in failed");
    } finally {
      setBusy(false);
    }
  };

  const fieldClass = (bad: boolean) =>
    `w-full rounded-lg border bg-[var(--hos-cell)] px-2.5 py-2 text-[16px] outline-none md:text-sm ${
      bad ? "border-[var(--hos-ruby,#EF4444)] ring-1 ring-[var(--hos-ruby,#EF4444)]" : "border-[var(--hos-line)]"
    }`;

  return (
    <div
      className={`fixed inset-0 z-[85] flex ${isPhone ? "items-stretch" : "items-center"} justify-center bg-black/40 p-0 sm:p-4`}
      data-testid="check-in-guest-grid"
    >
      <div
        className={`relative flex w-full flex-col overflow-hidden border border-[var(--hos-line)] bg-[var(--hos-canvas)] shadow-2xl ${
          isPhone ? "h-[100dvh]" : "max-h-[90vh] max-w-5xl rounded-2xl"
        }`}
        role="dialog"
        aria-label="Check in guests"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--hos-line)] px-4 py-3">
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--hos-ink-3)]">
              Check in
            </p>
            <h2 className="m-0 mt-1 text-lg font-semibold text-[var(--hos-ink)]">
              {stay.confirmationNo} · {stay.guestName}
            </h2>
            <p className="m-0 mt-0.5 text-[12px] text-[var(--hos-ink-3)]">
              Passport / CID is required. Nationality and phone are saved when entered.
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={close} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>

        {group ? (
          <div className="flex flex-wrap gap-2 border-b border-[var(--hos-line)] px-4 py-2">
            <Button
              size="sm"
              variant={leadForAll ? "primary" : "secondary"}
              data-testid="check-in-lead-all"
              onClick={() => setLeadForAll(true)}
            >
              Lead for all rooms
            </Button>
            <Button
              size="sm"
              variant={!leadForAll ? "primary" : "secondary"}
              data-testid="check-in-each-room"
              onClick={() => setLeadForAll(false)}
            >
              Each room
            </Button>
          </div>
        ) : null}

        {missingRoom ? (
          <div className="mx-4 mt-3 rounded-xl border border-[var(--hos-ruby,#EF4444)] bg-[var(--hos-cell)] px-3 py-2 text-sm text-[var(--hos-ruby,#EF4444)]">
            Assign a room before check-in.{" "}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => {
                close();
                openStay(stay.id);
              }}
            >
              Open stay
            </button>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          {isPhone ? (
            <div className="grid gap-3">
              {visibleRows.map((row) => (
                <GuestCard
                  key={row.stayId}
                  row={row}
                  tried={tried}
                  fieldClass={fieldClass}
                  onPatch={patch}
                />
              ))}
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-[var(--hos-ink-3)]">
                  <th className="px-2 py-2">Room</th>
                  <th className="px-2 py-2">Guest</th>
                  <th className="px-2 py-2">Passport / CID</th>
                  <th className="px-2 py-2">Nationality</th>
                  <th className="px-2 py-2">Phone</th>
                  <th className="px-2 py-2">Companion</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const idBad = tried && !assertGuestIdDocument(row.passportOrCid).ok;
                  const nameBad = tried && !row.guestName.trim();
                  return (
                    <tr key={row.stayId} className="border-t border-[var(--hos-line)] align-top">
                      <td className="px-2 py-2 font-mono text-xs">{row.roomLabel}</td>
                      <td className="px-2 py-2">
                        <input
                          data-testid={`check-in-name-${row.stayId}`}
                          className={fieldClass(nameBad)}
                          value={row.guestName}
                          onChange={(e) => patch(row.stayId, { guestName: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          data-testid={`check-in-id-${row.stayId}`}
                          className={fieldClass(idBad)}
                          value={row.passportOrCid}
                          onChange={(e) => patch(row.stayId, { passportOrCid: e.target.value })}
                          placeholder="P-… / CID-…"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <NationalityCombobox
                          value={row.nationality}
                          onChange={(nationality) => patch(row.stayId, { nationality })}
                          className={fieldClass(false)}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          data-testid={`check-in-phone-${row.stayId}`}
                          className={fieldClass(false)}
                          value={row.phone}
                          inputMode="tel"
                          onChange={(e) => patch(row.stayId, { phone: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className={fieldClass(false)}
                          value={row.companionName}
                          placeholder="Optional"
                          onChange={(e) => patch(row.stayId, { companionName: e.target.value })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {needDirtyPin ? (
          <div className="mx-4 mb-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
            <p className="m-0 text-[12px] font-semibold text-[var(--hos-ink)]">
              Dirty room — manager PIN to check in
            </p>
            <input
              type="password"
              inputMode="numeric"
              data-testid="check-in-dirty-pin"
              value={dirtyPin}
              onChange={(e) => setDirtyPin(e.target.value.replace(/\D/g, ""))}
              className="mt-2 w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 py-2 tracking-[0.3em]"
            />
          </div>
        ) : null}

        <div className="flex gap-2 border-t border-[var(--hos-line)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button variant="secondary" className="!min-h-12 flex-1" onClick={close} disabled={busy}>
            Back
          </Button>
          <Button
            className="hos-btn-ink !min-h-12 flex-[1.4]"
            data-testid="check-in-guest-submit"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? "Checking in…" : group ? "Check in party" : "Check in"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function GuestCard({
  row,
  tried,
  fieldClass,
  onPatch,
}: {
  row: RowDraft;
  tried: boolean;
  fieldClass: (bad: boolean) => string;
  onPatch: (id: string, next: Partial<RowDraft>) => void;
}) {
  const idBad = tried && !assertGuestIdDocument(row.passportOrCid).ok;
  const nameBad = tried && !row.guestName.trim();
  return (
    <div className="rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
      <p className="m-0 mb-2 font-mono text-[11px] text-[var(--hos-ink-3)]">{row.roomLabel}</p>
      <label className="mb-2 grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
        Guest
        <input
          data-testid={`check-in-name-${row.stayId}`}
          className={fieldClass(nameBad)}
          value={row.guestName}
          onChange={(e) => onPatch(row.stayId, { guestName: e.target.value })}
        />
      </label>
      <label className="mb-2 grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
        Passport / CID
        <input
          data-testid={`check-in-id-${row.stayId}`}
          className={fieldClass(idBad)}
          value={row.passportOrCid}
          onChange={(e) => onPatch(row.stayId, { passportOrCid: e.target.value })}
        />
      </label>
      <label className="mb-2 grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
        Nationality
        <NationalityCombobox
          value={row.nationality}
          onChange={(nationality) => onPatch(row.stayId, { nationality })}
          className={fieldClass(false)}
        />
      </label>
      <label className="mb-2 grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
        Phone
        <input
          className={fieldClass(false)}
          value={row.phone}
          inputMode="tel"
          onChange={(e) => onPatch(row.stayId, { phone: e.target.value })}
        />
      </label>
      <label className="grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
        Companion
        <input
          className={fieldClass(false)}
          value={row.companionName}
          onChange={(e) => onPatch(row.stayId, { companionName: e.target.value })}
        />
      </label>
    </div>
  );
}
