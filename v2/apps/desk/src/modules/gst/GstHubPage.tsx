import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { Button, GlassPanel, ModuleFrame } from "@hos-v2/ui";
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
        setError(body.error);
        return;
      }
      setArchive(body.monthsArchive || []);
      setGstRegistered(body.gstRegistered);
    } catch (e) {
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
      } finally {
        setLoading(false);
      }
      return;
    }
    navigate(`/gst/filing?ym=${encodeURIComponent(ym)}`);
  }

  return (
    <ModuleFrame
      eyebrow="Compliance · DRC"
      title="GST Hub"
      description="FY month grid · Filed months open read-only · RRCO 5% Bhutan GST"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => void load()}>
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button type="button" size="sm" onClick={() => navigate("/gst/filing")}>
            Open filing
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/gst/remit")}>
            Remit
          </Button>
        </div>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-[var(--hos-ink-2)]">
        <ShieldCheck className="h-4 w-4 text-emerald-500" />
        <span>
          {gstRegistered ? "GST registered" : "GST off / NIL"} · FY {fyStartYear}–
          {String(fyStartYear + 1).slice(2)} (1 Jul – 30 Jun)
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={() => setFyStartYear((y) => y - 1)}>
          ← FY
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setFyStartYear((y) => y + 1)}>
          FY →
        </Button>
      </div>

      {error ? (
        <p className="mb-3 rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          {error}
        </p>
      ) : null}

      {filedDetail ? (
        <GlassPanel className="mb-4 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-emerald-300">Filed · {filedDetail.periodYm}</p>
              <p className="text-xs text-[var(--hos-ink-3)]">
                RRNO {filedDetail.rrno || "—"} · Net Nu {formatGstNu(filedDetail.netPayableNu)} ·
                Output Nu {formatGstNu(filedDetail.outputGstNu)} · ITC Nu{" "}
                {formatGstNu(filedDetail.inputGstNu)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setFiledDetail(null)}>
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  navigate(`/gst/filing?ym=${encodeURIComponent(filedDetail.periodYm)}`)
                }
              >
                Open in wizard
              </Button>
            </div>
          </div>
        </GlassPanel>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {months.map((m) => {
          const row = byYm.get(m.ym);
          const status = row?.status || "open";
          const overdue = !row || status !== "filed" ? m.dueDay < today && m.ym < todayYm : false;
          const badge =
            status === "filed"
              ? "Locked"
              : status === "reconciled"
                ? "Draft"
                : overdue
                  ? "Overdue"
                  : "Open";
          return (
            <button
              key={m.ym}
              type="button"
              data-testid={`gst-month-${m.ym}`}
              className="rounded-xl border border-white/12 bg-[var(--hos-surface-opaque,#0f1419)] p-3 text-left transition hover:border-amber-400/40"
              onClick={() => void openMonth(m.ym)}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--hos-ink)]">{m.label}</span>
                <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                  {badge}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-[var(--hos-ink-3)]">{m.ym}</p>
              <p className="mt-2 text-xs text-[var(--hos-ink-2)]">
                {row
                  ? `Net Nu ${formatGstNu(row.netPayableNu)}${row.rrno ? ` · ${row.rrno}` : ""}`
                  : `Due ${m.dueDay}`}
              </p>
            </button>
          );
        })}
      </div>

      <p className="mt-4 text-xs text-[var(--hos-ink-3)]">
        Output GST from folio lines · Input GST from purchases ·{" "}
        <Link className="text-amber-300 underline" to="/bank-recon">
          Bank recon upload
        </Link>
      </p>
    </ModuleFrame>
  );
}
