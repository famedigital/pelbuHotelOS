import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, RefreshCw, Save, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button, GlassPanel, KpiCard, ModuleFrame } from "@hos-v2/ui";
import { activeBearer } from "../../lib/auth-session";
import {
  autoMatchGstBank,
  currentThimphuYm,
  fetchGstFiling,
  formatGstNu,
  gstWorkbookCsvUrl,
  patchGstBankLine,
  saveGstFiling,
  type GstFilingPayload,
} from "../../lib/gst-api";

export function GstFilingPage() {
  const [params, setParams] = useSearchParams();
  const [periodYm, setPeriodYm] = useState(() => params.get("ym") || currentThimphuYm());
  const [data, setData] = useState<GstFilingPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [rrno, setRrno] = useState("");
  const [adjOut, setAdjOut] = useState("0");
  const [adjIn, setAdjIn] = useState("0");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (ym: string) => {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchGstFiling(ym);
      if (!body.ok) {
        setData(null);
        setError(body.error);
        return;
      }
      setData(body);
      setRrno(body.rrno || "");
      setAdjOut(String(body.manualAdjOutputNu || 0));
      setAdjIn(String(body.manualAdjInputNu || 0));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const ym = params.get("ym") || currentThimphuYm();
    setPeriodYm(ym);
    void load(ym);
  }, [params, load]);

  function setYm(ym: string) {
    setPeriodYm(ym);
    setParams({ ym }, { replace: true });
  }

  async function persist(status?: "open" | "reconciled" | "filed") {
    setBusy(true);
    try {
      const res = await saveGstFiling({
        periodYm,
        status,
        manualAdjOutputNu: Number(adjOut) || 0,
        manualAdjInputNu: Number(adjIn) || 0,
        rrno: rrno || null,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(status === "filed" ? "Month filed" : "Filing saved");
      void load(periodYm);
    } finally {
      setBusy(false);
    }
  }

  async function downloadCsv() {
    const url = gstWorkbookCsvUrl(periodYm);
    const bearer = activeBearer();
    const res = await fetch(url, {
      headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
    });
    if (!res.ok) {
      toast.error("Workbook download failed");
      return;
    }
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `gst-${periodYm}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <ModuleFrame
      eyebrow="Compliance · DRC filing"
      title="GST filing wizard"
      description={
        data
          ? `${data.propertyName} · ${data.fromDay} → ${data.toDay}`
          : "Output folio GST · Input purchase GST · Bank match"
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-sm text-[var(--hos-ink)]"
            value={periodYm}
            onChange={(e) => setYm(e.target.value)}
          />
          <Button type="button" variant="ghost" size="sm" onClick={() => void load(periodYm)}>
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => void downloadCsv()}>
            <Download className="mr-1 h-3.5 w-3.5" />
            Excel CSV
          </Button>
          <Link className="text-sm font-semibold text-[var(--hos-primary)]" to="/gst">
            Hub
          </Link>
        </div>
      }
    >
      {error ? (
        <p className="mb-3 rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-sm text-[var(--hos-ruby)]">
          {error}
        </p>
      ) : null}

      {data ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Output GST" value={`Nu ${formatGstNu(data.outputGstNu)}`} />
            <KpiCard label="Input GST" value={`Nu ${formatGstNu(data.inputGstNu)}`} />
            <KpiCard label="Net payable" value={`Nu ${formatGstNu(data.netPayableNu)}`} />
            <KpiCard label="Remaining" value={`Nu ${formatGstNu(data.remainingNu)}`} />
          </div>

          {!data.gstRegistered ? (
            <p className="mb-3 rounded-lg border border-[var(--hos-brass)] bg-[rgba(245,158,11,0.08)] px-3 py-2 text-sm text-[var(--hos-ink)]">
              Property GST is off — output/input credit forced to Nu 0 (Settings / property flag).
            </p>
          ) : null}

          <GlassPanel className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs text-[var(--hos-ink-3)]">
              Manual adj output
              <input
                className="mt-1 block w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 font-mono text-sm text-[var(--hos-ink)]"
                value={adjOut}
                onChange={(e) => setAdjOut(e.target.value)}
              />
            </label>
            <label className="text-xs text-[var(--hos-ink-3)]">
              Manual adj input
              <input
                className="mt-1 block w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 font-mono text-sm text-[var(--hos-ink)]"
                value={adjIn}
                onChange={(e) => setAdjIn(e.target.value)}
              />
            </label>
            <label className="text-xs text-[var(--hos-ink-3)]">
              RRNO
              <input
                className="mt-1 block w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-sm text-[var(--hos-ink)]"
                value={rrno}
                onChange={(e) => setRrno(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => void persist()}>
                <Save className="mr-1 h-3.5 w-3.5" />
                Save draft
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void persist("reconciled")}
              >
                Reconciled
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy || data.status === "filed"}
                onClick={() => {
                  if (window.confirm("Mark this month filed for RRCO?")) void persist("filed");
                }}
              >
                File month
              </Button>
            </div>
          </GlassPanel>

          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <RegisterTable
              title={`Output · ${data.outputRows.length} lines`}
              headers={["Day", "Kind", "Description", "Sales", "GST"]}
              rows={data.outputRows.map((r) => [
                r.day,
                r.ref,
                r.description,
                formatGstNu(r.salesNu),
                formatGstNu(r.gstNu),
              ])}
            />
            <RegisterTable
              title={`Input · ${data.inputRows.length} bills`}
              headers={["Day", "Bill", "Supplier", "Taxable", "GST"]}
              rows={data.inputRows.map((r) => [
                r.day,
                r.ref,
                r.supplier,
                formatGstNu(r.purchaseNu),
                formatGstNu(r.gstNu),
              ])}
            />
          </div>

          <GlassPanel className="mb-3 flex flex-wrap items-center justify-between gap-2 p-3">
            <p className="text-sm text-[var(--hos-ink-2)]">
              Bank lines · {data.bankLines.length} · DRC paid Nu {formatGstNu(data.drcGstPaidNu)}
            </p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void autoMatchGstBank(periodYm)
                  .then((r) => {
                    if (!r.ok) toast.error(r.error);
                    else {
                      toast.success(`Matched ${r.matched} lines`);
                      void load(periodYm);
                    }
                  })
                  .finally(() => setBusy(false));
              }}
            >
              <Wand2 className="mr-1 h-3.5 w-3.5" />
              Auto-match bank
            </Button>
          </GlassPanel>

          <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--hos-line)] text-[11px] uppercase tracking-wide text-[var(--hos-ink-3)]">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2">Debit</th>
                  <th className="px-3 py-2">Credit</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Remark</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.bankLines.map((b) => (
                  <tr key={b.id} className="border-b border-[var(--hos-line)] align-top">
                    <td className="px-3 py-2 font-mono text-xs">{b.txnDate}</td>
                    <td className="max-w-[240px] px-3 py-2 text-xs text-[var(--hos-ink-2)]">
                      {b.description}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{formatGstNu(b.debitNu)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{formatGstNu(b.creditNu)}</td>
                    <td className="px-3 py-2 text-xs">{b.matchStatus}</td>
                    <td className="px-3 py-2 text-xs">{b.remarkCode || "—"}</td>
                    <td className="px-3 py-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          void patchGstBankLine({
                            lineId: b.id,
                            matchStatus: "manual",
                            remarkCode: b.remarkCode || "other",
                            remarkNote: "desk override",
                          }).then((r) => {
                            if (!r.ok) toast.error(r.error);
                            else {
                              toast.success("Line marked manual");
                              void load(periodYm);
                            }
                          });
                        }}
                      >
                        Manual
                      </Button>
                    </td>
                  </tr>
                ))}
                {!data.bankLines.length ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-sm text-[var(--hos-ink-3)]">
                      No bank lines in this month. Upload via{" "}
                      <Link className="font-semibold text-[var(--hos-primary)]" to="/bank-recon">
                        Bank recon
                      </Link>
                      .
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-[var(--hos-ink-3)]">
            Status: <strong>{data.status}</strong>
            {data.filedAt ? ` · filed ${data.filedAt.slice(0, 19)} by ${data.filedBy || "—"}` : ""}{" "}
            · Remitted Nu {formatGstNu(data.remittedNu)} ·{" "}
            <Link className="font-semibold text-[var(--hos-primary)]" to="/gst/remit">
              Record remittance
            </Link>
          </p>
        </>
      ) : loading ? (
        <p className="text-sm text-[var(--hos-ink-3)]">Loading filing…</p>
      ) : null}
    </ModuleFrame>
  );
}

function RegisterTable(props: {
  title: string;
  headers: string[];
  rows: string[][];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
      <div className="border-b border-[var(--hos-line)] px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
        {props.title}
      </div>
      <div className="max-h-72 overflow-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="sticky top-0 bg-[var(--hos-cell)] text-[11px] uppercase tracking-wide text-[var(--hos-ink-3)]">
            <tr>
              {props.headers.map((h) => (
                <th key={h} className="px-3 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {props.rows.map((row, i) => (
              <tr key={i} className="border-t border-[var(--hos-line)]">
                {row.map((cell, j) => (
                  <td key={j} className="px-3 py-1.5 text-xs text-[var(--hos-ink-2)]">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
            {!props.rows.length ? (
              <tr>
                <td
                  colSpan={props.headers.length}
                  className="px-3 py-6 text-center text-xs text-[var(--hos-ink-3)]"
                >
                  Empty register
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
