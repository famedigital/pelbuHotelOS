import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import { useFrontOfficeStore } from "../../lib/front-office-store";

/** In-place manager approval for "Strip GST from open bills" — the server checks the PIN. */
export function StripGstPinPanel({ onClose }: { onClose: () => void }) {
  const stripGstFromOpenBills = useFrontOfficeStore((s) => s.stripGstFromOpenBills);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    const res = await stripGstFromOpenBills(pin);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`GST removed from ${res.stays} stay bill(s)`, {
      description: `${res.linesReposted} line(s) re-posted · SC only · API ACK`,
    });
    setPin("");
    onClose();
  };

  return (
    <div className="grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2.5">
      <label className="grid gap-1 text-[11px] font-medium text-[var(--hos-ink-2)]">
        Manager PIN to re-post open bills without GST (4–8 digits)
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
          className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm tracking-[0.35em]"
        />
      </label>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || pin.length < 4} onClick={() => void run()}>
          {busy ? "Re-posting…" : "Strip GST"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
