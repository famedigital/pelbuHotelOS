import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, EmptyState, KpiCard } from "@hos-v2/ui";
import { formatNu } from "../../lib/front-office-store";
import {
  fetchVarianceReport,
  fmtNum,
  ISSUE_REASON_LABEL,
  type BarIssueReason,
  type VarianceReport,
} from "../../lib/bar-stock-api";
import { shortTime, thimphuToday } from "./bar-ui";

const RANGES = [
  { id: "7", label: "7 days", days: 7 },
  { id: "30", label: "30 days", days: 30 },
  { id: "90", label: "90 days", days: 90 },
] as const;

/** Owner view: who was on shift when bottles went missing, and what the bar really costs. */
export function BarVariancePanel({ onForbidden }: { onForbidden: () => void }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30");
  const [report, setReport] = useState<VarianceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const days = RANGES.find((r) => r.id === range)?.days ?? 30;
    setLoading(true);
    const res = await fetchVarianceReport(thimphuToday(-(days - 1)), thimphuToday());
    setLoading(false);
    if (!res.ok) {
      if (res.code === "FORBIDDEN") onForbidden();
      setError(res.error);
      return;
    }
    setError(null);
    setReport(res.data);
  }, [range, onForbidden]);

  useEffect(() => {
    void load();
  }, [load]);

  const trend = useMemo(
    () => [...(report?.shifts ?? [])].reverse().map((s) => s.varianceNu),
    [report],
  );
  const netNu = (report?.shifts ?? []).reduce((s, x) => s + x.varianceNu, 0);
  const issuesNu = (report?.issues ?? []).reduce((s, x) => s + x.costNu, 0);

  if (error && !report) {
    return (
      <EmptyState
        title="Variance report unavailable"
        description={error}
        action={
          <Button variant="secondary" onClick={() => void load()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="bar-variance">
      <div className="flex flex-wrap items-center gap-1.5">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRange(r.id)}
            aria-pressed={range === r.id}
            className={[
              "h-8 rounded-full border px-3 text-[12px] font-semibold",
              range === r.id
                ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]",
            ].join(" ")}
          >
            {r.label}
          </button>
        ))}
        {loading ? <span className="text-[12px] text-[var(--hos-ink-3)]">Loading…</span> : null}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Net count variance"
          value={`${netNu < 0 ? "−" : ""}${formatNu(Math.abs(netNu))}`}
          delta={`${report?.shifts.length ?? 0} shift counts`}
          sparkline={trend.length >= 2 ? trend : undefined}
          tile={netNu < 0 ? 4 : undefined}
        />
        <KpiCard
          label="Pour cost"
          value={report?.pourCost.pct != null ? `${report.pourCost.pct}%` : "—"}
          delta={
            report
              ? `${formatNu(report.pourCost.usedCostNu)} used / ${formatNu(report.pourCost.revenueNu)} sold`
              : "Cost ÷ bar sales"
          }
        />
        <KpiCard label="Logged issues (cost)" value={formatNu(issuesNu)} delta="Staff drinks, spills, comps" />
        <KpiCard
          label="Bar voids after fire"
          value={report?.barVoidsAfterFire.count ?? 0}
          delta={formatNu(report?.barVoidsAfterFire.nu ?? 0)}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Worst bottles">
          {(report?.bottles ?? []).length === 0 ? (
            <Empty text="No accepted shift counts in this range." />
          ) : (
            <Table head={["Bottle", "Counts", "Variance", "Nu"]}>
              {report!.bottles.map((b) => (
                <tr key={b.skuId}>
                  <td className="px-3 py-2 font-semibold text-[var(--hos-ink)]">{b.name}</td>
                  <td className="hos-num px-3 py-2 text-right">{b.counts}</td>
                  <td className={`hos-num px-3 py-2 text-right ${b.varianceBase < 0 ? "text-[var(--hos-ruby)]" : "text-[var(--hos-emerald)]"}`}>
                    {b.variancePegs != null ? `${fmtNum(b.variancePegs)} pegs` : `${fmtNum(b.varianceBase)} btl`}
                  </td>
                  <td className={`hos-num px-3 py-2 text-right font-semibold ${b.varianceNu < 0 ? "text-[var(--hos-ruby)]" : ""}`}>
                    {formatNu(b.varianceNu)}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>

        <Section title="Worst shifts">
          {(report?.shifts ?? []).length === 0 ? (
            <Empty text="No accepted shift counts in this range." />
          ) : (
            <Table head={["Accepted", "Outgoing → Incoming", "Short lines", "Nu"]}>
              {[...report!.shifts]
                .sort((a, b) => a.varianceNu - b.varianceNu)
                .slice(0, 15)
                .map((s) => (
                  <tr key={s.countId}>
                    <td className="px-3 py-2 text-[var(--hos-ink-2)]">{shortTime(s.acceptedAt)}</td>
                    <td className="px-3 py-2 font-semibold text-[var(--hos-ink)]">
                      {s.outgoing ?? "—"} → {s.incoming ?? "—"}
                    </td>
                    <td className="hos-num px-3 py-2 text-right">{s.shortLines}</td>
                    <td className={`hos-num px-3 py-2 text-right font-semibold ${s.varianceNu < 0 ? "text-[var(--hos-ruby)]" : ""}`}>
                      {formatNu(s.varianceNu)}
                    </td>
                  </tr>
                ))}
            </Table>
          )}
        </Section>

        <Section title="By bartender (outgoing shift)">
          {(report?.bartenders ?? []).length === 0 ? (
            <Empty text="No bartender shifts counted yet." />
          ) : (
            <Table head={["Bartender", "Shifts", "Nu"]}>
              {report!.bartenders.map((b) => (
                <tr key={b.name}>
                  <td className="px-3 py-2 font-semibold text-[var(--hos-ink)]">{b.name}</td>
                  <td className="hos-num px-3 py-2 text-right">{b.shifts}</td>
                  <td className={`hos-num px-3 py-2 text-right font-semibold ${b.varianceNu < 0 ? "text-[var(--hos-ruby)]" : ""}`}>
                    {formatNu(b.varianceNu)}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>

        <Section title="Logged issues by reason">
          {(report?.issues ?? []).length === 0 ? (
            <Empty text="No staff drinks, spills or comps logged." />
          ) : (
            <Table head={["Reason", "Entries", "Cost"]}>
              {report!.issues.map((i) => (
                <tr key={i.reason}>
                  <td className="px-3 py-2 font-semibold text-[var(--hos-ink)]">
                    {ISSUE_REASON_LABEL[i.reason as BarIssueReason] ?? i.reason}
                  </td>
                  <td className="hos-num px-3 py-2 text-right">{i.count}</td>
                  <td className="hos-num px-3 py-2 text-right">{formatNu(i.costNu)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
      <h3 className="m-0 text-[13px] font-bold text-[var(--hos-ink)]">{title}</h3>
      {children}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="m-0 py-4 text-center text-[12px] text-[var(--hos-ink-3)]">{text}</p>;
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-auto">
      <table className="w-full text-left text-[12.5px]">
        <thead>
          <tr className="border-b border-[var(--hos-line)] text-[10.5px] uppercase text-[var(--hos-ink-3)]">
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 ${i === 0 || (i === 1 && head.length === 4 && h.includes("→")) ? "" : "text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--hos-line)]">{children}</tbody>
      </table>
    </div>
  );
}
