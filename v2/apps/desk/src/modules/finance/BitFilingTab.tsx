import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Plus,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge, Button } from "@hos-v2/ui";
import type { HotelBooks } from "@hos-v2/domain";
import { assetCategoryMeta, calcAssetValuation, useAssetsStore } from "../../lib/assets-store";
import { Kpi, csv, nu } from "./finance-ui";

type AddBack = { id: string; reason: string; amount: number };

const STEPS = [
  { id: 1, title: "FY & Entity" },
  { id: 2, title: "Revenue & COGS" },
  { id: 3, title: "Assets & Dep." },
  { id: 4, title: "Adjust & Credits" },
  { id: 5, title: "Review & Export" },
] as const;

/**
 * 5-Step Guided Bhutan BIT Filing Wizard.
 * Pulls live P&L from Postgres (`books`) and live Fixed Assets depreciation from `useAssetsStore`.
 */
export function BitFilingTab({
  books,
  from,
  to,
}: {
  books: HotelBooks | null;
  from: string;
  to: string;
}) {
  const assets = useAssetsStore((s) => s.assets);
  const [step, setStep] = useState(1);
  const [entityType, setEntityType] = useState<"company" | "individual" | "custom">("company");
  const [bitRatePct, setBitRatePct] = useState(30);
  const [fyLabel, setFyLabel] = useState(() => {
    const y = Number(from.slice(0, 4)) || new Date().getFullYear();
    return `FY ${y}-${String(y + 1).slice(2)} (1 Jul – 30 Jun)`;
  });
  const [revenueConfirmed, setRevenueConfirmed] = useState(false);
  const [tdsCredits, setTdsCredits] = useState(0);
  const [advanceTaxPaid, setAdvanceTaxPaid] = useState(0);
  const [addBacks, setAddBacks] = useState<AddBack[]>([]);
  const [newReason, setNewReason] = useState("");
  const [newAmt, setNewAmt] = useState("");

  const activeAssetRows = useMemo(
    () =>
      assets
        .filter((a) => a.status !== "disposed")
        .map((a) => ({ ...a, ...calcAssetValuation(a, to) })),
    [assets, to],
  );

  const salesNet = books?.salesNet ?? 0;
  const cogs = books?.cogs ?? 0;
  const opex = books?.opex ?? 0;
  const accountingProfit = salesNet - cogs - opex;
  const totalDepreciation = useMemo(
    () => Math.round(activeAssetRows.reduce((s, r) => s + r.annualDepreciation, 0)),
    [activeAssetRows],
  );
  const totalAddBacks = useMemo(
    () => Math.round(addBacks.reduce((s, a) => s + Math.max(0, a.amount), 0)),
    [addBacks],
  );
  const taxableProfit = Math.max(0, accountingProfit - totalDepreciation + totalAddBacks);
  const grossBit = Math.round((taxableProfit * Math.max(0, bitRatePct)) / 100);
  const netBitPayable = grossBit - Math.max(0, tdsCredits) - Math.max(0, advanceTaxPaid);

  function addDisallowed() {
    const reason = newReason.trim();
    const amount = Number(newAmt) || 0;
    if (!reason || amount <= 0) return;
    setAddBacks((prev) => [...prev, { id: `ab-${Date.now()}`, reason, amount }]);
    setNewReason("");
    setNewAmt("");
  }

  function exportBitPack() {
    const rows: Array<[string, string, number]> = [
      ["Meta", fyLabel, 0],
      ["Summary", "Gross Revenue (net of GST & SC)", salesNet],
      ["Summary", "Cost of Sales (COGS)", -cogs],
      ["Summary", "Operating Expenses", -opex],
      ["Summary", "Accounting Profit / (Loss)", accountingProfit],
      ["Assets", "Less: Annual Depreciation (from /assets)", -totalDepreciation],
      ["Adjustment", "Add: Disallowed / Add-back Expenses", totalAddBacks],
      ["Tax", "Estimated Taxable Profit", taxableProfit],
      ["Tax", `Gross BIT (${bitRatePct}%)`, grossBit],
      ["Credit", "Less: TDS Deducted by Clients", -tdsCredits],
      ["Credit", "Less: Advance BIT Paid", -advanceTaxPaid],
      ["Result", netBitPayable >= 0 ? "Net BIT Payable" : "Estimated BIT Refund", netBitPayable],
    ];
    for (const a of activeAssetRows) {
      rows.push([
        "Asset Schedule",
        `${a.assetCode} ${a.name} (${assetCategoryMeta(a.category).label}, ${a.depreciationRatePct}% ${a.depreciationMethod.toUpperCase()})`,
        a.annualDepreciation,
      ]);
    }
    for (const ab of addBacks) {
      rows.push(["Add-Back", ab.reason, ab.amount]);
    }
    const res = csv(`bit-wizard-pack-${from}_${to}.csv`, ["Section", "Item", "Amount_Nu"], rows);
    toast.success(`Exported BIT Filing Pack (${res.rows} rows)`, { description: res.filename });
  }

  const checks = [
    { label: "Live Postgres P&L loaded", ok: Boolean(books) },
    { label: "Revenue & COGS reviewed", ok: revenueConfirmed },
    { label: `Fixed assets linked (${activeAssetRows.length} active)`, ok: activeAssetRows.length > 0 },
    { label: "Tax rate configured", ok: bitRatePct > 0 },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Stepper Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="m-0 text-sm font-bold text-[var(--hos-ink)]">
            Bhutan BIT Filing Wizard · Step {step} of 5
          </h3>
          <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
            {fyLabel} · Period {from} → {to}
          </p>
        </div>
        <Badge tone={books ? "success" : "vip"}>
          {books ? "Live books linked" : "Loading live books…"}
        </Badge>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {STEPS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStep(s.id)}
            className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
              step === s.id
                ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                : step > s.id
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
            }`}
          >
            <span>{s.id}.</span> {s.title}
          </button>
        ))}
      </div>

      {/* Live Preview KPI Strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Kpi label="Accounting profit" value={nu(accountingProfit)} tone={accountingProfit >= 0 ? "good" : "bad"} />
        <Kpi label="Asset dep. (−)" value={nu(totalDepreciation)} />
        <Kpi label="Add-backs (+)" value={nu(totalAddBacks)} />
        <Kpi label="Taxable profit" value={nu(taxableProfit)} />
        <Kpi
          label={netBitPayable >= 0 ? "Est. BIT payable" : "Est. BIT refund"}
          value={nu(Math.abs(netBitPayable))}
          tone={netBitPayable > 0 ? "bad" : "good"}
        />
      </div>

      {/* ── STEP 1: FY & Entity ─────────────────────────────────────────── */}
      {step === 1 ? (
        <div className="grid gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-[var(--hos-ink-2)]">
            Bhutan Fiscal Year Label
            <input
              value={fyLabel}
              onChange={(e) => setFyLabel(e.target.value)}
              className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--hos-ink-2)]">
            Entity Tax Regime
            <select
              value={entityType}
              onChange={(e) => {
                const next = e.target.value as typeof entityType;
                setEntityType(next);
                if (next === "company") setBitRatePct(30);
                if (next === "individual") setBitRatePct(25);
              }}
              className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2"
            >
              <option value="company">Hotel / Company (BIT 30%)</option>
              <option value="individual">Sole Prop / Individual (25% est.)</option>
              <option value="custom">Custom Rate</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--hos-ink-2)]">
            Effective BIT Rate (%)
            <input
              type="number"
              min={0}
              max={50}
              value={bitRatePct}
              onChange={(e) => {
                setEntityType("custom");
                setBitRatePct(Number(e.target.value) || 0);
              }}
              className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
            />
          </label>
        </div>
      ) : null}

      {/* ── STEP 2: Revenue & COGS ──────────────────────────────────────── */}
      {step === 2 ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 text-xs">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Revenue (net GST)" value={nu(salesNet)} />
            <Kpi label="Cost of sales" value={nu(cogs)} />
            <Kpi label="Operating expenses" value={nu(opex)} />
            <Kpi label="Gross profit" value={nu(salesNet - cogs)} tone="good" />
          </div>
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 font-semibold text-[var(--hos-ink)]">
            <input
              type="checkbox"
              checked={revenueConfirmed}
              onChange={(e) => setRevenueConfirmed(e.target.checked)}
            />
            I have verified Revenue, COGS, and Operating Expenses for {from} → {to}
          </label>
        </div>
      ) : null}

      {/* ── STEP 3: Fixed Assets & Depreciation (auto-linked to /assets) ─ */}
      {step === 3 ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="m-0 text-xs font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                Auto-Linked Fixed Assets ({activeAssetRows.length} active)
              </h4>
              <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                Annual depreciation pulled directly from your Fixed Assets Register.
              </p>
            </div>
            <Button size="sm" variant="secondary" asChild>
              <Link to="/assets">
                Manage Assets <ExternalLink className="ml-1 size-3.5" />
              </Link>
            </Button>
          </div>

          <div className="divide-y divide-[var(--hos-line)]/60">
            {activeAssetRows.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-semibold text-[var(--hos-ink)]">
                    {a.assetCode} · {a.name}
                  </div>
                  <div className="text-[10px] text-[var(--hos-ink-3)]">
                    {assetCategoryMeta(a.category).label} · {a.depreciationRatePct}%{" "}
                    {a.depreciationMethod.toUpperCase()} · Cost {nu(a.costNu)} · WDV {nu(a.writtenDownValue)}
                  </div>
                </div>
                <span className="font-mono font-bold text-[var(--hos-ruby)]">
                  −{nu(a.annualDepreciation)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex justify-between border-t border-[var(--hos-line)] pt-2 font-bold">
            <span>Total Annual Depreciation Deduction</span>
            <span className="font-mono text-[var(--hos-ruby)]">−{nu(totalDepreciation)}</span>
          </div>
        </div>
      ) : null}

      {/* ── STEP 4: Add-backs & Credits ─────────────────────────────────── */}
      {step === 4 ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 text-xs">
            <h4 className="m-0 text-xs font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              TDS &amp; Advance Tax Credits
            </h4>
            <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
              TDS Deducted by Clients (Nu)
              <input
                type="number"
                min={0}
                value={tdsCredits}
                onChange={(e) => setTdsCredits(Number(e.target.value) || 0)}
                className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
              />
            </label>
            <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
              Advance BIT Already Paid (Nu)
              <input
                type="number"
                min={0}
                value={advanceTaxPaid}
                onChange={(e) => setAdvanceTaxPaid(Number(e.target.value) || 0)}
                className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 text-xs">
            <h4 className="m-0 text-xs font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              Disallowed / Add-Back Expenses
            </h4>
            {addBacks.map((ab) => (
              <div
                key={ab.id}
                className="flex items-center justify-between gap-2 border-b border-[var(--hos-line)]/60 py-1.5"
              >
                <span className="truncate">{ab.reason}</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-[var(--hos-ruby)]">
                    +{nu(ab.amount)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${ab.reason}`}
                    onClick={() => setAddBacks((prev) => prev.filter((x) => x.id !== ab.id))}
                  >
                    <Trash2 className="size-3.5 text-[var(--hos-ink-3)] hover:text-[var(--hos-ruby)]" />
                  </button>
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-2 pt-1">
              <input
                placeholder="Reason (e.g. penalty)"
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
                className="min-h-9 min-w-[140px] flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
              />
              <input
                type="number"
                min={0}
                placeholder="Nu"
                value={newAmt}
                onChange={(e) => setNewAmt(e.target.value)}
                className="min-h-9 w-24 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 font-mono"
              />
              <Button size="sm" variant="secondary" onClick={addDisallowed}>
                <Plus className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── STEP 5: Review & Export ─────────────────────────────────────── */}
      {step === 5 ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 text-xs">
          <div className="grid gap-1.5 sm:grid-cols-2">
            {checks.map((c) => (
              <div
                key={c.label}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 font-semibold ${
                  c.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                }`}
              >
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                {c.label}
              </div>
            ))}
          </div>

          <div className="divide-y divide-[var(--hos-line)]/60 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 py-1">
            <div className="flex justify-between py-2">
              <span>Accounting Profit / (Loss)</span>
              <span className="font-mono font-semibold">{nu(accountingProfit)}</span>
            </div>
            <div className="flex justify-between py-2">
              <span>Less: Annual Depreciation (/assets)</span>
              <span className="font-mono text-[var(--hos-ruby)]">−{nu(totalDepreciation)}</span>
            </div>
            <div className="flex justify-between py-2">
              <span>Add: Disallowed Expenses</span>
              <span className="font-mono">+{nu(totalAddBacks)}</span>
            </div>
            <div className="flex justify-between py-2 font-bold">
              <span>Taxable Profit</span>
              <span className="font-mono">{nu(taxableProfit)}</span>
            </div>
            <div className="flex justify-between py-2">
              <span>Gross BIT ({bitRatePct}%)</span>
              <span className="font-mono">{nu(grossBit)}</span>
            </div>
            <div className="flex justify-between py-2">
              <span>Less: TDS &amp; Advance Tax Credits</span>
              <span className="font-mono text-[var(--hos-emerald)]">
                −{nu(tdsCredits + advanceTaxPaid)}
              </span>
            </div>
            <div className="flex justify-between py-2.5 text-sm font-bold">
              <span>{netBitPayable >= 0 ? "Net BIT Payable" : "Estimated BIT Refund"}</span>
              <span className="font-mono">{nu(Math.abs(netBitPayable))}</span>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" onClick={exportBitPack}>
              <Download className="mr-1 size-3.5" /> Download BIT Filing Pack (CSV)
            </Button>
          </div>
        </div>
      ) : null}

      {/* Wizard Prev / Next Navigation */}
      <div className="flex items-center justify-between border-t border-[var(--hos-line)] pt-3">
        <Button
          size="sm"
          variant="secondary"
          disabled={step === 1}
          onClick={() => setStep((s) => Math.max(1, s - 1))}
        >
          <ChevronLeft className="mr-1 size-3.5" /> Back
        </Button>
        {step < 5 ? (
          <Button size="sm" onClick={() => setStep((s) => Math.min(5, s + 1))}>
            Next Step <ChevronRight className="ml-1 size-3.5" />
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={exportBitPack}>
            <Download className="mr-1 size-3.5" /> Export CSV
          </Button>
        )}
      </div>
    </div>
  );
}
