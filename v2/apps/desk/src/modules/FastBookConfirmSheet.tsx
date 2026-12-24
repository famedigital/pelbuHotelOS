/**
 * After FastBook: confirmation, not StayHub.
 * Agent → proforma print / WhatsApp. Same-day walk-in → check-in grid. Future stays → Done.
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, useIsPhone } from "@hos-v2/ui";
import { MessageCircle, Printer, X } from "lucide-react";
import {
  formatNu,
  groupMembers,
  nightsBetween,
  useFrontOfficeStore,
} from "../lib/front-office-store";
import { useCommercialStore } from "../lib/commercial-store";
import { whatsappBillUrl, whatsappPhoneDigits } from "../lib/pos-bill-output";
import { InvoiceModal } from "./InvoiceModal";
import { GroupInvoiceModal } from "./GroupInvoiceModal";

export function FastBookConfirmSheet() {
  const stayId = useFrontOfficeStore((s) => s.fastBookConfirmStayId);
  const close = useFrontOfficeStore((s) => s.closeFastBookConfirm);
  const openStay = useFrontOfficeStore((s) => s.openStay);
  const openCheckInCapture = useFrontOfficeStore((s) => s.openCheckInCapture);
  const stays = useFrontOfficeStore((s) => s.stays);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const cardLabel = useFrontOfficeStore((s) => s.fastBookConfirmCardLabel);
  const agents = useCommercialStore((s) => s.agents);
  const isPhone = useIsPhone();
  const [proformaOpen, setProformaOpen] = useState(false);
  const [groupProformaOpen, setGroupProformaOpen] = useState(false);

  const stay = stayId ? stays.find((s) => s.id === stayId) ?? null : null;
  const party = useMemo(() => {
    if (!stay) return [];
    if (stay.groupId) return groupMembers(stays, stay.groupId);
    return [stay];
  }, [stay, stays]);

  if (!stay) return null;

  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const rooms = party.length;
  const quoted = party.reduce((sum, s) => sum + (s.nightlyNet || 0) * nightsBetween(s.checkIn, s.checkOut), 0);
  const isAgent = stay.source === "agent" || Boolean(stay.agencyName);
  const sameDayWalkIn = stay.source === "walk_in" && stay.checkIn === businessDate;
  const agent = agents.find(
    (a) => a.name.trim().toLowerCase() === (stay.agencyName ?? "").trim().toLowerCase(),
  );
  const waPhone = agent?.contact || stay.guestPhone || "";

  const shareWhatsApp = () => {
    const text = [
      `Proforma ${stay.confirmationNo}`,
      stay.agencyName || stay.guestName,
      `${stay.checkIn} → ${stay.checkOut} · ${nights}N · ${stay.mealPlan}`,
      `${rooms} room${rooms === 1 ? "" : "s"}`,
      `Quoted room net ${formatNu(quoted)}`,
      "Not a tax invoice · booking reference only",
    ].join("\n");
    const url = whatsappBillUrl(waPhone, text);
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      toast.error("WhatsApp did not open. Allow pop-ups, then send again.");
      return;
    }
    toast.success(
      whatsappPhoneDigits(waPhone).length >= 8
        ? "WhatsApp proforma ready"
        : "WhatsApp opened — pick the agent chat",
    );
  };

  return (
    <>
      <div
        className={`fixed inset-0 z-[80] flex ${isPhone ? "items-stretch" : "items-center"} justify-center bg-black/40 p-0 sm:p-4`}
        data-testid="fast-book-confirm"
      >
        <button type="button" className="absolute inset-0 cursor-default" aria-label="Close" onClick={close} />
        <div
          className={`relative flex w-full flex-col overflow-hidden border border-[var(--hos-line)] bg-[var(--hos-canvas)] shadow-2xl ${
            isPhone
              ? "h-[100dvh]"
              : "max-w-lg rounded-2xl"
          }`}
          role="dialog"
          aria-label="Booking confirmed"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--hos-line)] px-4 py-3">
            <div className="min-w-0">
              <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--hos-ink-3)]">
                Booking confirmed
              </p>
              <h2 className="m-0 mt-1 truncate text-lg font-semibold text-[var(--hos-ink)]">
                {stay.confirmationNo}
              </h2>
              <p className="m-0 mt-0.5 text-[12px] text-[var(--hos-ink-3)]">
                {stay.agencyName || stay.guestName} · {rooms} room{rooms === 1 ? "" : "s"} · {nights}N · {stay.mealPlan}
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={close} aria-label="Close">
              <X className="size-4" />
            </Button>
          </div>

          <div className="grid gap-2 px-4 py-3 text-sm text-[var(--hos-ink)]">
            <p className="m-0">
              {stay.checkIn} → {stay.checkOut}
            </p>
            <p className="m-0 text-[var(--hos-ink-2)]">
              Quoted total {formatNu(quoted)} · room net {formatNu(stay.nightlyNet)}/n
              {party.some((p) => p.roomNumber) ? ` · ${party.map((p) => p.roomNumber || "unassigned").join(", ")}` : ""}
            </p>
            {cardLabel ? (
              <p className="m-0 text-[12px] text-[var(--hos-ink-3)]" data-testid="fast-book-confirm-card">
                Rate card {cardLabel}
              </p>
            ) : null}
            {isAgent ? (
              <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">
                Send the proforma to the agent. Guest passports wait until check-in.
              </p>
            ) : sameDayWalkIn ? (
              <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">
                Guest is arriving today. Check in captures passport / CID.
              </p>
            ) : (
              <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">
                Stay is reserved. Open it from Stay View or Reservations when needed.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 border-t border-[var(--hos-line)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {isAgent ? (
              <>
                <Button
                  className="hos-btn-ink !min-h-12 w-full"
                  data-testid="fast-book-confirm-proforma"
                  onClick={() => {
                    if (stay.groupId && party.length > 1) setGroupProformaOpen(true);
                    else setProformaOpen(true);
                  }}
                >
                  <Printer className="size-4" />
                  Proforma
                </Button>
                <Button
                  variant="secondary"
                  className="!min-h-12 w-full"
                  data-testid="fast-book-confirm-whatsapp"
                  onClick={shareWhatsApp}
                >
                  <MessageCircle className="size-4" />
                  WhatsApp proforma
                </Button>
              </>
            ) : null}
            {sameDayWalkIn ? (
              <Button
                className="hos-btn-ink !min-h-12 w-full"
                data-testid="fast-book-confirm-check-in"
                onClick={() => {
                  close();
                  openCheckInCapture(stay.id);
                }}
              >
                Check in
              </Button>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                className="!min-h-11"
                data-testid="fast-book-confirm-open-stay"
                onClick={() => {
                  close();
                  openStay(stay.id);
                }}
              >
                Open stay
              </Button>
              <Button className="hos-btn-ink !min-h-11" data-testid="fast-book-confirm-done" onClick={close}>
                Done
              </Button>
            </div>
          </div>
        </div>
      </div>

      <InvoiceModal
        open={proformaOpen}
        stay={stay}
        stream={isAgent ? "master" : "personal"}
        initialKind="proforma"
        onClose={() => setProformaOpen(false)}
      />
      <GroupInvoiceModal
        open={groupProformaOpen && Boolean(stay.groupId)}
        onClose={() => setGroupProformaOpen(false)}
        stays={party}
        groupName={stay.groupName}
        agencyName={stay.agencyName}
      />
    </>
  );
}
