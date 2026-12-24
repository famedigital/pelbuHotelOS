import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { Button, EmptyState, SheetFrame, SheetGrid, SheetMoreMenu, SheetRibbon } from "@hos-v2/ui";
import {
  currentThimphuDay,
  currentThimphuYm,
  fetchGstFiling,
  formatGstNu,
  fyMonths,
  fyStartYearForYm,
  type GstFilingPayload,
  type GstMonthArchive,
} from "../../lib/gst-api";

export function GstHubPage() {
  const navigate = useNavigate();
  const today = useMemo(() => currentThimphuDay(), []);
  const todayYm = useMemo(() => currentThimphuYm(), []);
  const [fyStartYear, setFyStartYear] = useState(() => fyStartYearForYm(todayYm));
  const [archive, setArchive] = useState<GstMonthArchive[]>([]);
  const [gstRegistered, setGstRegistered] = useState(true);
  const [filedDetail, setFiledDetail] = useState<GstFilingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const months = useMemo(() => fyMonths(fyStartYear), [fyStartYear]);
  const byYm = useMemo(() => {
    const m = new Map<string, GstMonthArchive>();
    for (const row of archive) m.set(row.periodYm, row);
    return m;
  }, [archive]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchGstFiling(todayYm);
      if (!body.ok) {
        setError(
          body.error === "DATABASE_REQUIRED"
            ? "GST filing needs the hotel database"
            : body.error,
        );
        return;
      }
      setArchive(body.monthsArchive || []);
      setGstRegistered(body.gstRegistered);
    } catch (e) {
      console.error("[gst] hub load failed", e);
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [todayYm]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openMonth(ym: string) {
    const row = byYm.get(ym);
    if (row?.status === "filed") {
      setLoading(true);
      try {
        const body = await fetchGstFiling(ym);
        if (body.ok) setFiledDetail(body);
        else setError(body.error);
      } catch (e) {
        console.error("[gst] filed month load failed", e);
        setError(e instanceof Error ? e.message : "Could not open filed month");
      } finally {
        setLoading(false);
      }
      return;
    }
    navigate(`/gst/filing?ym=${encodeURIComponent(ym)}`);
  }

  const rows = months.map((m) => {
    const row = byYm.get(m.ym);
    const status = row?.status || "open";
    const overdue = status !== "filed" && m.dueDay < today && m.ym < todayYm;
    const badge = status === "filed" ? "Filed" : status === "reconciled" ? "Draft" : overdue ? "Overdue" : "Open";
    return { m, row, badge };
  });

  return (
    <SheetFrame>
      <SheetRibbon
        title="GST"
        find={
          <>
            <Button type="button" variant="ghost" size="sm" onClick={() => setFyStartYear((y) => y - 1)}>
              ← FY
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setFyStartYear((y) => y + 1)}>
              FY →
            </Button>
          </>
        }
        chips={
          <span className="hos-sheet-chip">
            <ShieldCheck className="mr-1 inline size-3.5" />
            {gstRegistered ? "GST registered" : "GST off / NIL"} · FY {fyStartYear}–{String(fyStartYear + 1).slice(2)}
          </span>
        }
        more={
          <SheetMoreMenu
            items={[
              { id: "refresh", label: "Refresh", onSelect: () => void load() },
              { id: "remit", label: "Remit", onSelect: () => navigate("/gst/remit") },
              { id: "finance", label: "Finance", onSelect: () => navigate("/finance") },
              { id: "bank", label: "Bank recon", onSelect: () => navigate("/bank-recon") },
            ]}
          />
        }
        primary={
          <Button type="button" size="sm" onClick={() => navigate("/gst/filing")}>
            Open filing
          </Button>
        }
      />
      <SheetGrid>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-2">

        {error ? (
          <p className="rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-sm text-[var(--hos-ruby)]">{error}</p>
        ) : null}

        {filedDetail ? (
          <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="m-0 text-sm font-semibold text-emerald-800">Filed · {filedDetail.periodYm}</p>
                <p className="m-0 text-xs text-[var(--hos-ink-2)]">
                  RRNO {filedDetail.rrno || "—"} · Output Nu {formatGstNu(filedDetail.outputGstNu)} · Input Nu{" "}
                  {formatGstNu(filedDetail.inputGstNu)} · Net Nu {formatGstNu(filedDetail.netPayableNu)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setFiledDetail(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => navigate(`/gst/filing?ym=${encodeURIComponent(filedDetail.periodYm)}`)}
                >
                  Open in wizard
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
          {loading && archive.length === 0 ? (
            <p className="p-4 text-xs text-[var(--hos-ink-3)]">Loading GST months…</p>
          ) : rows.length === 0 ? (
            <EmptyState title="No GST months" description="The financial year register could not be built." />
          ) : (
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="sticky top-0 bg-[var(--hos-cell)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                <tr className="border-b border-[var(--hos-line)]">
                  <th className="px-3 py-2">Month</th>
                  <th className="px-3 py-2">Due</th>
                  <th className="px-3 py-2 text-right">Output</th>
                  <th className="px-3 py-2 text-right">Input</th>
                  <th className="px-3 py-2 text-right">Net</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">RRNO</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ m, row, badge }) => (
                  <tr
                    key={m.ym}
                    data-testid={`gst-month-${m.ym}`}
                    className="cursor-pointer border-b border-[var(--hos-line)] hover:bg-[rgba(15,23,42,0.03)]"
                    onClick={() => void openMonth(m.ym)}
                  >
                    <td className="px-3 py-2 font-semibold text-[var(--hos-ink)]">{m.label}</td>
                    <td className="px-3 py-2 font-mono text-[var(--hos-ink-2)]">{m.dueDay}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatGstNu(row?.outputGstNu ?? 0)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatGstNu(row?.inputGstNu ?? 0)}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{formatGstNu(row?.netPayableNu ?? 0)}</td>
                    <td className="px-3 py-2">{badge}</td>
                    <td className="px-3 py-2 font-mono text-[var(--hos-ink-3)]">{row?.rrno || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <p className="m-0 shrink-0 text-[11px] text-[var(--hos-ink-3)]">
          Output GST from folio lines · Input GST from posted purchase bills
        </p>
        </div>
      </SheetGrid>
    </SheetFrame>
  );
}
