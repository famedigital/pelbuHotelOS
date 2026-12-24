import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Landmark, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button, GlassPanel, KpiCard, ModuleFrame } from "@hos-v2/ui";
import {
  currentThimphuDay,
  currentThimphuYm,
  fetchGstFiling,
  formatGstNu,
  postGstRemittance,
  type GstFilingPayload,
} from "../../lib/gst-api";

export function GstRemitPage() {
  const [periodYm, setPeriodYm] = useState(() => currentThimphuYm());
  const [data, setData] = useState<GstFilingPayload | null>(null);
  const [amount, setAmount] = useState("");
  const [rrno, setRrno] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [paidOn, setPaidOn] = useState(() => currentThimphuDay());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(ym = periodYm) {
    setError(null);
    const res = await fetchGstFiling(ym);
    if (!res.ok) {
      setData(null);
      setError(res.error);
      return;
    }
    setData(res);
    if (res.remainingNu > 0 && !amount) setAmount(String(res.remainingNu));
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ModuleFrame
      eyebrow="Finance · DRC"
      title="GST remittance"
      description="Output − Input GST · record Payment Advice / RRNO paid to government"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-sm text-[var(--hos-ink)]"
            value={periodYm}
            onChange={(e) => setPeriodYm(e.target.value)}
            data-testid="gst-remit-ym"
          />
          <Button type="button" variant="ghost" size="sm" onClick={() => void load(periodYm)}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            Load
          </Button>
          <Link className="text-sm font-semibold text-[var(--hos-primary)]" to="/gst">
            Hub
          </Link>
        </div>
      }
    >
      {data ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Output GST" value={`Nu ${formatGstNu(data.outputGstNu)}`} />
          <KpiCard label="Input GST" value={`Nu ${formatGstNu(data.inputGstNu)}`} />
          <KpiCard label="Net payable" value={`Nu ${formatGstNu(data.netPayableNu)}`} />
          <KpiCard label="Remitted" value={`Nu ${formatGstNu(data.remittedNu)}`} />
        </div>
      ) : null}

      {error ? (
        <p className="mb-3 rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-sm text-[var(--hos-ruby)]">
          {error}
        </p>
      ) : null}

      <GlassPanel className="mb-4 space-y-3 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--hos-ink-3)]">
          <Landmark className="h-4 w-4" />
          Record remittance to DRC
        </div>
        <p className="text-xs text-[var(--hos-ink-3)]">
          Remaining:{" "}
          <span className="font-mono font-semibold text-[var(--hos-ink)]">
            Nu {data ? formatGstNu(data.remainingNu) : "—"}
          </span>
          . Not supplier AP — government remittance only.
        </p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const amt = Number(amount);
            if (!(amt > 0)) {
              toast.error("Enter a positive amount");
              return;
            }
            setBusy(true);
            void postGstRemittance({
              periodYm,
              amountBtn: amt,
              paidOn,
              rrno: rrno || undefined,
              reference: reference || undefined,
              note: note || undefined,
            })
              .then((r) => {
                if (!r.ok) {
                  toast.error(r.error);
                  return;
                }
                toast.success("GST remittance recorded");
                setAmount("");
                setRrno("");
                setReference("");
                setNote("");
                void load(periodYm);
              })
              .finally(() => setBusy(false));
          }}
        >
          <label className="text-xs text-[var(--hos-ink-3)]">
            Amount Nu
            <input
              className="mt-1 block w-36 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 font-mono text-sm text-[var(--hos-ink)]"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
          <label className="text-xs text-[var(--hos-ink-3)]">
            Paid on
            <input
              type="date"
              className="mt-1 block rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-sm text-[var(--hos-ink)]"
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
              required
            />
          </label>
          <label className="text-xs text-[var(--hos-ink-3)]">
            RRNO
            <input
              className="mt-1 block w-40 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-sm text-[var(--hos-ink)]"
              value={rrno}
              onChange={(e) => setRrno(e.target.value)}
            />
          </label>
          <label className="text-xs text-[var(--hos-ink-3)]">
            Journal / ref
            <input
              className="mt-1 block w-40 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-sm text-[var(--hos-ink)]"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </label>
          <label className="text-xs text-[var(--hos-ink-3)]">
            Note
            <input
              className="mt-1 block w-48 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-sm text-[var(--hos-ink)]"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <Button type="submit" size="sm" disabled={busy}>
            Save remittance
          </Button>
        </form>
      </GlassPanel>

      {data?.remittances?.length ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-[var(--hos-line)] text-[11px] uppercase tracking-wide text-[var(--hos-ink-3)]">
              <tr>
                <th className="px-3 py-2">Paid</th>
                <th className="px-3 py-2">Amount</th>
                <th className="px-3 py-2">RRNO</th>
                <th className="px-3 py-2">Ref</th>
              </tr>
            </thead>
            <tbody>
              {data.remittances.map((r) => (
                <tr key={r.id} className="border-b border-[var(--hos-line)]">
                  <td className="px-3 py-2 font-mono text-xs">{r.paid_on}</td>
                  <td className="px-3 py-2 font-mono">Nu {formatGstNu(r.amount_btn)}</td>
                  <td className="px-3 py-2">{r.rrno || "—"}</td>
                  <td className="px-3 py-2 text-[var(--hos-ink-3)]">{r.reference || r.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-[var(--hos-ink-3)]">No remittances for this month yet.</p>
      )}
    </ModuleFrame>
  );
}
