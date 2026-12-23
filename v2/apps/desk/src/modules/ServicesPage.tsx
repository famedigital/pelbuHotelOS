import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, GlassPanel, KpiCard,
  ModuleFrame,
  StatusLegend,
} from "@hos-v2/ui";
import { chargeKindTaxPolicy } from "@hos-v2/domain";
import { formatNu, useFrontOfficeStore, type FolioLineKind } from "../lib/front-office-store";
import { useExtrasStore, type ServiceJob } from "../lib/extras-store";

const KINDS: { id: ServiceJob["kind"]; label: string; transport: boolean }[] = [
  { id: "airport", label: "Airport transfer / cab", transport: true },
  { id: "hotspring", label: "Hot stone bath / spa", transport: false },
  { id: "hike", label: "Tiger's Nest guided hike", transport: false },
  { id: "bike", label: "Mountain bike hire", transport: false },
];

/** Hotel vehicle = service (SC + GST); paid out = hotel paid a taxi for the guest (exact amount). */
type CabBilling = "transport" | "paid_out";

export function ServicesPage() {
  const reduce = useReducedMotion();
  const services = useExtrasStore((s) => s.services);
  const bookService = useExtrasStore((s) => s.bookService);
  const advanceService = useExtrasStore((s) => s.advanceService);
  const postCharge = useFrontOfficeStore((s) => s.postCharge);
  const stays = useFrontOfficeStore((s) => s.stays);
  const inHouse = stays.filter((s) => s.status === "checked_in");
  const [kind, setKind] = useState<ServiceJob["kind"]>("airport");
  const [stayId, setStayId] = useState(inHouse[0]?.id ?? "");
  const [detail, setDetail] = useState("");
  const [when, setWhen] = useState(new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 16));
  const [amountRaw, setAmountRaw] = useState("");
  const [cabBilling, setCabBilling] = useState<CabBilling>("transport");
  const [receiptNote, setReceiptNote] = useState("");
  const [busy, setBusy] = useState(false);
  const meta = KINDS.find((k) => k.id === kind)!;
  const chargeKind: FolioLineKind = meta.transport ? cabBilling : "adjustment";
  const policy = chargeKindTaxPolicy(chargeKind);

  const submit = async () => {
    const stay = inHouse.find((s) => s.id === stayId);
    const net = Math.round(Number(amountRaw) * 100) / 100;
    const note = receiptNote.trim();
    if (!detail.trim()) {
      toast.error("Add the details (route, time, guest count)");
      return;
    }
    if (!Number.isFinite(net) || net <= 0) {
      toast.error("Enter the amount (Nu)");
      return;
    }
    if (stay && chargeKind === "paid_out" && note.length < 2) {
      toast.error("Receipt note is required for money paid on the guest's behalf");
      return;
    }
    setBusy(true);
    if (stay) {
      const label = chargeKind === "paid_out" ? "Paid out" : meta.label;
      const posted = await postCharge(
        stay.id,
        `${label} · ${detail.trim()}${note ? ` · ${note}` : ""}`,
        net,
        chargeKind,
        "Services Desk",
        "personal",
        crypto.randomUUID(),
      );
      if (!posted.ok) {
        setBusy(false);
        toast.error(posted.error);
        return;
      }
    }
    const job = bookService({
      kind,
      guest: stay?.guestName ?? "Walk-in",
      room: stay?.roomNumber ?? null,
      when: new Date(when).toISOString(),
      detail: detail.trim(),
      netAmount: net,
    });
    setBusy(false);
    setAmountRaw("");
    setReceiptNote("");
    toast.success(stay ? "Service booked · posted to guest bill" : "Service booked (walk-in, not billed)", {
      description: `${job.kind} · ${formatNu(job.netAmount)}`,
    });
  };

  return (
    <ModuleFrame
      title="Guest Services"
      description="Spa · transfers · activities"
      actions={
        <StatusLegend
          dense
          items={[
            { id: "booked", label: "Booked", swatch: "var(--hos-primary)" },
            { id: "run", label: "In progress", swatch: "var(--hos-brass)" },
            { id: "done", label: "Done", swatch: "var(--hos-emerald)" },
          ]}
        />
      }
    >
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="m-0 text-2xl font-bold text-[var(--hos-ink)]">Guest Services</h1>
          <Badge tone="default" className="border border-[var(--hos-primary)]">PBH · Spa · Hike</Badge>
        </div>
        <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
          Airport dispatch · hot stone bath · Tiger's Nest · bike hire equipment log
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {KINDS.map((k) => (
          <KpiCard key={k.id} label={k.label} value={services.filter((s) => s.kind === k.id).length} />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <GlassPanel className="flex flex-col gap-2 p-3.5">
          <strong className="text-sm">Book service</strong>
          <select value={kind} onChange={(e) => setKind(e.target.value as ServiceJob["kind"])} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs">
            {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
          <select value={stayId} onChange={(e) => setStayId(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs">
            <option value="">Walk-in / external</option>
            {inHouse.map((s) => <option key={s.id} value={s.id}>Rm {s.roomNumber} · {s.guestName}</option>)}
          </select>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs" />
          <input
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder={meta.transport ? "Route · e.g. Hotel → PBH airport, 2 pax" : "Details"}
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs"
          />
          {meta.transport ? (
            <div className="grid grid-cols-2 gap-1.5" data-testid="services-cab-billing">
              {(
                [
                  { id: "transport", label: "Hotel cab", hint: "Our vehicle · SC + GST" },
                  { id: "paid_out", label: "Paid out", hint: "Taxi paid for guest · exact" },
                ] as const
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setCabBilling(o.id)}
                  className={`rounded-lg border px-2 py-1.5 text-left text-[11px] ${
                    cabBilling === o.id
                      ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                      : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
                  }`}
                >
                  <span className="block font-semibold">{o.label}</span>
                  <span className="block opacity-80">{o.hint}</span>
                </button>
              ))}
            </div>
          ) : null}
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amountRaw}
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d.]/g, "");
              if (/^\d*(\.\d{0,2})?$/.test(v)) setAmountRaw(v);
            }}
            placeholder={chargeKind === "paid_out" ? "Exact amount paid · Nu" : "Amount before tax · Nu"}
            data-testid="services-amount"
            className="hos-num rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs"
          />
          {chargeKind === "paid_out" ? (
            <input
              value={receiptNote}
              maxLength={160}
              onChange={(e) => setReceiptNote(e.target.value)}
              placeholder="Receipt no. / driver paid (required)"
              data-testid="services-receipt-note"
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs"
            />
          ) : null}
          <p className="m-0 text-[10px] text-[var(--hos-ink-3)]">
            {policy.scApplicable ? "Service charge" : "No service charge"} ·{" "}
            {policy.gstApplicable ? "GST if the hotel charges GST" : "No GST"}
          </p>
          <motion.div whileTap={reduce ? undefined : { scale: 0.97 }}>
            <Button disabled={busy} onClick={() => void submit()}>
              {busy ? "Posting…" : stayId ? "Book & post to guest bill" : "Book (walk-in)"}
            </Button>
          </motion.div>
        </GlassPanel>

        <GlassPanel className="p-3.5">
          <strong className="text-sm">Dispatch board</strong>
          <ul className="mt-2 m-0 list-none space-y-2 p-0">
            {services.map((s) => (
              <li key={s.id} className="hos-cell flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs">
                <div>
                  <div className="font-semibold capitalize text-[var(--hos-ink)]">{s.kind} · {s.guest}</div>
                  <div className="text-[10px] text-[var(--hos-ink-3)]">{s.detail} · {new Date(s.when).toLocaleString()} · Rm {s.room ?? "—"}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={s.status === "done" ? "success" : s.status === "dispatched" ? "teal" : "default"}>{s.status}</Badge>
                  {s.status !== "done" ? (
                    <Button size="sm" variant="secondary" onClick={() => { advanceService(s.id); toast.message("Status advanced"); }}>Advance</Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </GlassPanel>
      </div>
    </div>
    </ModuleFrame>
  );
}
