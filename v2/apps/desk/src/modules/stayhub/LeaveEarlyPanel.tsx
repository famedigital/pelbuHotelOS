import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import { earlyDeparturePlan, quoteNight } from "@hos-v2/domain";
import { formatNu, useFrontOfficeStore, type Stay } from "../../lib/front-office-store";

export function canLeaveEarly(stay: Stay, businessDate: string): boolean {
  return (
    stay.status === "checked_in" && earlyDeparturePlan(stay.checkIn, stay.checkOut, businessDate).ok
  );
}

/**
 * In-sheet "Leaving early" ask (replaces the footer row — never a stacked dialog).
 * Server moves check-out to today, reverses unused nights on both bills, posts the optional
 * fee; staff then settle and check out as usual.
 */
export function LeaveEarlyPanel({
  stay,
  onDone,
  onCancel,
}: {
  stay: Stay;
  onDone: (checkOut: string) => void;
  onCancel: () => void;
}) {
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const earlyDeparture = useFrontOfficeStore((s) => s.earlyDeparture);
  const [reason, setReason] = useState("");
  const [feeRaw, setFeeRaw] = useState("");
  const [busy, setBusy] = useState(false);

  const plan = earlyDeparturePlan(stay.checkIn, stay.checkOut, businessDate);
  const newCheckOut = plan.ok ? plan.checkOut : stay.checkOut;
  const dropped = plan.ok ? plan.unusedNights : [];
  const feeNet = feeRaw === "" ? 0 : Number(feeRaw);
  const feeValid = Number.isFinite(feeNet) && feeNet >= 0;
  const feeGross = feeValid && feeNet > 0 ? quoteNight(feeNet, "net").totalBtn : 0;
  const canSubmit = !busy && reason.trim().length >= 2 && feeValid && dropped.length > 0;

  return (
    <div
      className="grid w-full gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
      data-testid="stayhub-leave-early-panel"
    >
      <strong className="text-[13px] font-semibold text-[var(--hos-ink)]">
        Leaving early · check-out {newCheckOut}
      </strong>
      <p className="text-[11px] text-[var(--hos-ink-2)]">
        {dropped.length} unused night(s) ({dropped.join(", ")}) come off the bill — room and meals,
        guest and agency bills. The room is freed for those nights.
      </p>
      <label className="grid gap-1 text-[11px] font-medium text-[var(--hos-ink-2)]">
        Reason (shown on the bill)
        <input
          type="text"
          maxLength={200}
          value={reason}
          data-testid="stayhub-leave-early-reason"
          onChange={(e) => setReason(e.target.value)}
          className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
        />
      </label>
      <label className="grid gap-1 text-[11px] font-medium text-[var(--hos-ink-2)]">
        Early departure fee · Nu before tax (optional)
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={feeRaw}
          data-testid="stayhub-leave-early-fee"
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d.]/g, "");
            if (/^\d*(\.\d{0,2})?$/.test(v)) setFeeRaw(v);
          }}
          className="hos-num rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
        />
        {feeGross > 0 ? (
          <span className="text-[11px] text-[var(--hos-ink-2)]">
            With service charge + GST ≈ {formatNu(feeGross)}
          </span>
        ) : null}
      </label>
      <div className="flex gap-2">
        <Button
          size="sm"
          data-testid="stayhub-leave-early-confirm"
          disabled={!canSubmit}
          onClick={() => {
            void (async () => {
              setBusy(true);
              const res = await earlyDeparture(stay.id, { reason, feeNet });
              setBusy(false);
              if (!res.ok) {
                toast.error("Could not shorten the stay", { description: res.error });
                return;
              }
              toast.success(
                `Check-out moved to ${res.checkOut} · ${res.nightsDropped} night(s) removed`,
              );
              onDone(res.checkOut);
            })();
          }}
        >
          {busy ? "Updating bill…" : "Update bill & check out"}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
