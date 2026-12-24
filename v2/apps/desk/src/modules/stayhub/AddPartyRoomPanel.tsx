import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import { moveFromDatePlan } from "@hos-v2/domain";
import { holdDeskRoom, releaseDeskHold } from "../../lib/room-hold";
import {
  formatNu,
  roomOpenForStay,
  useFrontOfficeStore,
  type RoomTypeCode,
  type Stay,
} from "../../lib/front-office-store";

/**
 * In-sheet "Add room to party": a new booking from a chosen night to the same check-out, in the
 * same group with the same agency, meal plan and billing mode. Inline panel — never a second modal.
 */
export function AddPartyRoomPanel({ stay, onClose }: { stay: Stay; onClose: () => void }) {
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const stays = useFrontOfficeStore((s) => s.stays);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const roomHolds = useFrontOfficeStore((s) => s.roomHolds);
  const holdTokenRef = useRef<string | null>(null);
  const addRoomToParty = useFrontOfficeStore((s) => s.addRoomToParty);
  const openStay = useFrontOfficeStore((s) => s.openStay);

  const nights = useMemo(() => {
    const split = moveFromDatePlan({
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      businessDate,
      inHouse: stay.status === "checked_in",
    });
    return split.ok ? split.movedNights : [];
  }, [stay.checkIn, stay.checkOut, stay.status, businessDate]);

  const types = useMemo(() => {
    const seen = new Map<RoomTypeCode, string>();
    for (const r of rooms) if (!seen.has(r.typeCode)) seen.set(r.typeCode, r.typeName);
    return [...seen.entries()].map(([code, name]) => ({ code, name }));
  }, [rooms]);

  const [fromDate, setFromDate] = useState(nights[0] ?? "");
  const [typeCode, setTypeCode] = useState<RoomTypeCode>(stay.typeCode);
  const [roomId, setRoomId] = useState("");
  const [guestName, setGuestName] = useState(`${stay.guestName} · +1`);
  const [rateRaw, setRateRaw] = useState(String(stay.nightlyNet));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      void releaseDeskHold(holdTokenRef.current);
      holdTokenRef.current = null;
    };
  }, []);

  const openRooms = useMemo(() => {
    if (!fromDate) return [];
    const probe: Stay = { ...stay, id: "__party-room__", checkIn: fromDate };
    return rooms.filter((r) => r.typeCode === typeCode && roomOpenForStay(stays, r, probe));
  }, [rooms, stays, stay, fromDate, typeCode, roomHolds]);

  const rate = rateRaw === "" ? NaN : Number(rateRaw);
  const canSubmit =
    !busy && Boolean(fromDate) && guestName.trim().length >= 2 && Number.isFinite(rate) && rate >= 0;

  if (nights.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 text-[12px] text-[var(--hos-ink-2)]">
        No nights left on this stay to add a room for.
        <Button size="sm" variant="ghost" className="ml-2" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }

  return (
    <div
      className="grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
      data-testid="stayhub-add-party-room"
    >
      <strong className="text-[13px] font-semibold text-[var(--hos-ink)]">
        Add room to party · until {stay.checkOut}
      </strong>
      <p className="m-0 text-[11px] text-[var(--hos-ink-2)]">
        Same {stay.groupName ? `group (${stay.groupName})` : "party"}
        {stay.agencyName ? `, agency ${stay.agencyName}` : ""}, {stay.mealPlan} meals and billing.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs font-medium text-[var(--hos-ink-2)]">
          From night
          <select
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setRoomId("");
            }}
            className="rounded-[10px] border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
          >
            {nights.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-[var(--hos-ink-2)]">
          Room type
          <select
            value={typeCode}
            onChange={(e) => {
              setTypeCode(e.target.value as RoomTypeCode);
              setRoomId("");
            }}
            className="rounded-[10px] border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
          >
            {types.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-[var(--hos-ink-2)]">
          Room
          <select
            value={roomId}
            onChange={(e) => {
              const id = e.target.value;
              void (async () => {
                if (!id) {
                  await releaseDeskHold(holdTokenRef.current);
                  holdTokenRef.current = null;
                  setRoomId("");
                  return;
                }
                const held = await holdDeskRoom({
                  deskRoomId: id,
                  checkIn: fromDate || stay.checkIn,
                  checkOut: stay.checkOut,
                  previousToken: holdTokenRef.current,
                });
                if (!held.ok) {
                  const room = rooms.find((r) => r.id === id);
                  toast.error(`Room ${room?.number ?? ""} was just taken`, { description: held.error });
                  return;
                }
                holdTokenRef.current = held.holdToken;
                setRoomId(id);
              })();
            }}
            className="rounded-[10px] border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
          >
            <option value="">Assign later</option>
            {openRooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.number} · {r.hkStatus}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-[var(--hos-ink-2)]">
          Room rate · Nu / night
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={rateRaw}
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d.]/g, "");
              if (/^\d*(\.\d{0,2})?$/.test(v)) setRateRaw(v);
            }}
            className="hos-num rounded-[10px] border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
          />
        </label>
      </div>
      <label className="grid gap-1 text-xs font-medium text-[var(--hos-ink-2)]">
        Guest in the new room
        <input
          type="text"
          maxLength={120}
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
          className="rounded-[10px] border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
        />
      </label>
      {openRooms.length === 0 && fromDate ? (
        <p className="m-0 text-[11px] text-[var(--hos-ruby)]">
          No free {types.find((t) => t.code === typeCode)?.name ?? typeCode} room from {fromDate} —
          book now and assign later, or pick another type.
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          size="sm"
          data-testid="stayhub-add-party-room-confirm"
          disabled={!canSubmit}
          onClick={() => {
            void (async () => {
              setBusy(true);
              const res = await addRoomToParty(stay.id, {
                fromDate,
                typeCode,
                roomId: roomId || null,
                guestName,
                nightlyNet: rate,
              });
              setBusy(false);
              if (!res.ok) {
                toast.error("Room not added", { description: res.error });
                return;
              }
              toast.success(
                `Room added · ${res.stay.roomNumber ? `Rm ${res.stay.roomNumber}` : "assign later"} · ${formatNu(rate)}/night from ${fromDate}`,
                res.warning ? { description: res.warning } : undefined,
              );
              onClose();
              openStay(res.stay.id);
            })();
          }}
        >
          {busy ? "Booking…" : "Add room"}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
