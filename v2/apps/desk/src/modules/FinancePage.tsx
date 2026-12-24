import { useEffect, useMemo, useState, useTransition } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Download,
  Printer,
  Search,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  EmptyState,
  GlassPanel,
  GlassTiltCard,
  ModuleFrame,
  MorphTabs,
  StatusLegend,
} from "@hos-v2/ui";
import {
  folioTotals,
  formatNu,
  useFrontOfficeStore,
} from "../lib/front-office-store";
import { useCommercialStore } from "../lib/commercial-store";
import { useExtrasStore } from "../lib/extras-store";
import { useSettingsStore } from "../lib/settings-store";
import { useFiscalStore } from "../lib/fiscal-store";
import { useEnterpriseOpsStore } from "../lib/enterprise-ops-store";
import {
  buildBankReconSummary,
  buildExpenseGlance,
  buildExpenseRows,
  buildIncomeGlance,
  buildIncomeRows,
  defaultPeriod,
  exportCsv,
  type MoneyFilter,
} from "../lib/finance-reports";
import { fetchBooks } from "../lib/finance-books-api";
import type { HotelBooks } from "@hos-v2/domain";
import { BalanceSheetTab, ProfitLossTab, TrialBalanceTab } from "./finance/BooksTabs";
import { BitFilingTab } from "./finance/BitFilingTab";
import { PaidUnpaidBar } from "./PaidUnpaidBar";
import { BillsReceivablePayableDesk } from "./BillsReceivablePayableDesk";

type FinTab =
  | "overview"
  | "income"
  | "expense"
  | "recon"
  | "pl"
  | "bs"
  | "tb"
  | "bit"
  | "fiscal"
  | "bills"
  | "till";

const FIN_TABS: readonly FinTab[] = [
  "overview",
  "income",
  "expense",
  "recon",
  "pl",
  "bs",
  "tb",
  "bit",
  "fiscal",
  "bills",
  "till",
] as const;

function parseFinTab(raw: string | null): FinTab {
  if (raw && (FIN_TABS as readonly string[]).includes(raw)) return raw as FinTab;
  return "overview";
}

export function FinancePage() {
  const [, start] = useTransition();
  const [searchParams, setSearchParams] = useSearchParams();
  const period0 = defaultPeriod();
  const [tab, setTabState] = useState<FinTab>(() =>
    parseFinTab(searchParams.get("tab")),
  );
  const [from, setFrom] = useState(period0.from);
  const [to, setTo] = useState(period0.to);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<MoneyFilter["status"]>("all");
  const [dept, setDept] = useState<MoneyFilter["dept"]>("all");

  const setTab = (next: FinTab) => {
    setTabState(next);
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === "overview") p.delete("tab");
        else p.set("tab", next);
        return p;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    const fromUrl = parseFinTab(searchParams.get("tab"));
    setTabState((cur) => (cur === fromUrl ? cur : fromUrl));
  }, [searchParams]);

  const docs = useExtrasStore((s) => s.fiscalDocs);
  const shifts = useExtrasStore((s) => s.tillShifts);
  const deposits = useExtrasStore((s) => s.bankDeposits);
  const issueFiscal = useExtrasStore((s) => s.issueFiscal);
  const settleFiscalWithReceipt = useExtrasStore((s) => s.settleFiscalWithReceipt);
  const voidFiscalDoc = useExtrasStore((s) => s.voidFiscalDoc);
  const reissueFiscalDoc = useExtrasStore((s) => s.reissueFiscalDoc);
  const peekGaplessDocNo = useExtrasStore((s) => s.peekGaplessDocNo);
  const closeTillShift = useExtrasStore((s) => s.closeTillShift);
  const matchDeposit = useExtrasStore((s) => s.matchDeposit);
  const agents = useCommercialStore((s) => s.agents);
  const stays = useFrontOfficeStore((s) => s.stays);
  const purchases = useFiscalStore((s) => s.purchases);
  const tillBalance = useFiscalStore((s) => s.tillBalance);
  const bankLines = useEnterpriseOpsStore((s) => s.bankLines);
  const tpn = useSettingsStore((s) => s.tpn);
  const drcEinvoiceStatus = useSettingsStore((s) => s.drcEinvoiceStatus);

  const [count, setCount] = useState(48250);
  const [depAmt, setDepAmt] = useState(40000);
  const [depRef, setDepRef] = useState("BNB-WIRE-9921");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const filter: MoneyFilter = useMemo(
    () => ({ from, to, query, status, dept }),
    [from, to, query, status, dept],
  );

  const income = useMemo(
    () => buildIncomeRows({ stays, fiscalDocs: docs, filter }),
    [stays, docs, filter],
  );
  const expenses = useMemo(
    () => buildExpenseRows({ purchases, filter }),
    [purchases, filter],
  );

  const guestAr = stays
    .filter((s) => s.status === "checked_in")
    .reduce((sum, s) => sum + Math.max(0, folioTotals(s).balance), 0);
  const agentAr = useMemo(
    () => agents.reduce((sum, a) => sum + Math.max(0, Number((a as { balance?: number }).balance ?? 0)), 0),
    [agents],
  );
  const recon = buildBankReconSummary(bankLines);

  const [books, setBooks] = useState<HotelBooks | null>(null);
  const [booksErr, setBooksErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setBooksErr(null);
    void fetchBooks(from, to)
      .then((res) => {
        if (!alive) return;
        setBooks(res.books);
      })
      .catch((e) => {
        if (!alive) return;
        setBooks(null);
        setBooksErr(e instanceof Error ? e.message : "Could not load live books");
      });
    return () => {
      alive = false;
    };
  }, [from, to]);

  const netProfitDisplay = books ? books.net : income.reduce((s, r) => s + r.amount, 0) - expenses.reduce((s, r) => s + r.amount, 0);

  const incomeTotal = income.reduce((s, r) => s + r.amount, 0);
  const incomePaid = income.reduce((s, r) => s + r.paid, 0);
  const expenseTotal = expenses.reduce((s, r) => s + r.amount, 0);
  const incomeGlance = useMemo(() => buildIncomeGlance(income), [income]);
  const expenseGlance = useMemo(() => buildExpenseGlance(expenses), [expenses]);

  const openShift = shifts.find((s) => !s.closedAt);

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((d) => {
      if (status === "paid" && d.settlementStatus !== "paid") return false;
      if (status === "unpaid" && d.settlementStatus === "paid") return false;
      const d0 = d.at.slice(0, 10);
      if (d0 < from || d0 > to) return false;
      if (!q) return true;
      return (
        d.docNo.toLowerCase().includes(q) ||
        d.party.toLowerCase().includes(q) ||
        d.kind.toLowerCase().includes(q)
      );
    });
  }, [docs, query, status, from, to]);

  function exportIncome() {
    const res = exportCsv(
      `income-${from}_${to}.csv`,
      ["Date", "Source", "Ref", "Party", "Dept", "Amount", "Paid", "Balance", "Status"],
      income.map((r) => [
        r.date,
        r.source,
        r.ref,
        r.party,
        r.dept,
        String(r.amount),
        String(r.paid),
        String(r.balance),
        r.status,
      ]),
    );
    toast.success(`Exported ${res.rows} income rows`, { description: res.filename });
  }

  function exportExpenses() {
    const res = exportCsv(
      `expenses-${from}_${to}.csv`,
      ["Date", "Ref", "Party", "Category", "Amount", "Mode", "Status"],
      expenses.map((r) => [
        r.date,
        r.ref,
        r.party,
        r.category,
        String(r.amount),
        r.paymentMode,
        r.status,
      ]),
    );
    toast.success(`Exported ${res.rows} expense rows`, { description: res.filename });
  }

  function exportStatement(kind: "pl" | "bs" | "tb") {
    if (!books) {
      toast.error("Live books not loaded yet");
      return;
    }
    const rows =
      kind === "pl" ? books.pnlRows : kind === "bs" ? books.balanceRows : books.trialRows;
    const res = exportCsv(
      `${kind}-${from}_${to}.csv`,
      ["Ledger", "Debit", "Credit"],
      rows.map((r) => [r.ledger, String(r.debit), String(r.credit)]),
    );
    toast.success(`Exported ${res.rows} lines`, { description: res.filename });
  }

  return (
    <ModuleFrame
      title="Finance Hub"
      description="Income · expense · bank recon · P&L · balance sheet · trial balance · fiscal"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusLegend
            dense
            className="hidden md:flex"
            items={[
              { id: "cash", label: "Cash", swatch: "var(--hos-emerald)" },
              { id: "ar", label: "AR", swatch: "var(--hos-brass)" },
              { id: "tax", label: "Tax", swatch: "var(--hos-primary)" },
            ]}
          />
          <Badge tone="default" className="border border-[var(--hos-primary)]">
            {from} → {to}
          </Badge>
          <Link
            to="/gst"
            className="rounded-xl border border-white/15 px-3 py-1.5 text-sm text-amber-200 hover:bg-white/5"
          >
            GST Hub · DRC
          </Link>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="hos-glass-card flex flex-wrap items-end gap-2 p-3">
          <label className="grid gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
            From
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs text-[var(--hos-ink)]"
            />
          </label>
          <label className="grid gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
            To
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs text-[var(--hos-ink)]"
            />
          </label>
          <div className="hos-search-field min-w-[180px] flex-1">
            <Search className="hos-search-icon" strokeWidth={1.75} aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search party · ref · journal"
              className="hos-search-input w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-2 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(["all", "paid", "unpaid"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold capitalize ${
                  status === s
                    ? "border-[var(--hos-primary)] text-[var(--hos-primary)]"
                    : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {(["all", "rooms", "fnb", "other"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDept(d)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold capitalize ${
                  dept === d
                    ? "border-[var(--hos-primary)] text-[var(--hos-primary)]"
                    : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <GlassTiltCard className="p-3.5" glowColor="emerald">
            <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Income</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(incomeTotal)}</div>
          </GlassTiltCard>
          <GlassTiltCard className="p-3.5" glowColor="brass">
            <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Collected</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(incomePaid)}</div>
          </GlassTiltCard>
          <GlassTiltCard className="p-3.5" glowColor="brand">
            <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Expenses</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(expenseTotal)}</div>
          </GlassTiltCard>
          <GlassTiltCard className="p-3.5" glowColor="emerald">
            <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Net (P&L)</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(netProfitDisplay)}</div>
          </GlassTiltCard>
          <GlassTiltCard className="p-3.5" glowColor="brand">
            <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Bank open</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(recon.openIn + recon.openOut)}</div>
          </GlassTiltCard>
          <GlassTiltCard className="p-3.5" glowColor="brass">
            <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">AR total</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(guestAr + agentAr)}</div>
          </GlassTiltCard>
        </div>

        <MorphTabs
          glowId="finHubTab"
          value={tab}
          onChange={(id) => setTab(parseFinTab(id))}
          size="md"
          items={[
            { id: "overview", label: "Overview" },
            { id: "income", label: "Income", count: income.length },
            { id: "expense", label: "Expense", count: expenses.length },
            { id: "recon", label: "Bank recon", count: recon.open },
            { id: "pl", label: "P&L" },
            { id: "bs", label: "Balance sheet" },
            { id: "tb", label: "Trial balance" },
            { id: "bit", label: "BIT Filing" },
            { id: "fiscal", label: "Fiscal", count: docs.length },
            { id: "bills", label: "Bills R / P" },
            { id: "till", label: "Till" },
          ]}
        />

        {tab === "bills" ? <BillsReceivablePayableDesk /> : null}

        {tab === "overview" ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <GlassPanel className="p-4">
              <h3 className="m-0 text-sm font-bold">Period snapshot</h3>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <dt className="text-[var(--hos-ink-3)]">Room + fiscal income</dt>
                <dd className="text-right font-mono font-semibold">{formatNu(incomeTotal)}</dd>
                <dt className="text-[var(--hos-ink-3)]">Purchase expenses</dt>
                <dd className="text-right font-mono font-semibold">{formatNu(expenseTotal)}</dd>
                <dt className="text-[var(--hos-ink-3)]">Guest AR</dt>
                <dd className="text-right font-mono">{formatNu(guestAr)}</dd>
                <dt className="text-[var(--hos-ink-3)]">Agent AR</dt>
                <dd className="text-right font-mono">{formatNu(agentAr)}</dd>
                <dt className="text-[var(--hos-ink-3)]">Bank match %</dt>
                <dd className="text-right font-mono">{recon.matchPct}%</dd>
                <dt className="text-[var(--hos-ink-3)]">Till balance</dt>
                <dd className="text-right font-mono">{formatNu(tillBalance)}</dd>
              </dl>
            </GlassPanel>
            <GlassPanel className="p-4">
              <h3 className="m-0 text-sm font-bold">Quick actions</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setTab("income")}>
                  Income detail
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setTab("expense")}>
                  Expense detail
                </Button>
                <Button size="sm" variant="secondary" asChild>
                  <Link to="/bank-recon" className="inline-flex items-center gap-1">
                    <Wallet className="size-3.5" /> Full bank recon
                  </Link>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => exportStatement("pl")}>
                  <Download className="mr-1 size-3.5" /> Export P&L
                </Button>
              </div>
              <p className="mt-3 text-[11px] text-[var(--hos-ink-3)]">
                TPN {tpn} · DRC {drcEinvoiceStatus} · Next {peekGaplessDocNo("INV")}
              </p>
            </GlassPanel>
          </div>
        ) : null}

        {tab === "income" ? (
          <div className="flex flex-col gap-3">
            <GlassPanel className="p-3.5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Bookings</div>
                  <div className="mt-1 text-lg font-bold tabular-nums">{incomeGlance.bookings}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Income</div>
                  <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(incomeGlance.income)}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Collected</div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-[var(--hos-emerald)]">
                    {formatNu(incomeGlance.collected)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Dues</div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-[var(--hos-ruby)]">
                    {formatNu(incomeGlance.dues)}
                  </div>
                </div>
              </div>
              <PaidUnpaidBar
                className="mt-3"
                paid={incomeGlance.collected}
                unpaid={incomeGlance.dues}
              />
              {incomeGlance.months.length > 0 ? (
                <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5">
                  {incomeGlance.months.map((m) => (
                    <div
                      key={m.key}
                      className="shrink-0 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
                    >
                      <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                        {m.label}
                      </div>
                      <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
                        {formatNu(m.amount)}
                      </div>
                      <div className="text-[10px] text-[var(--hos-ink-3)]">
                        {m.count} · dues {formatNu(m.dues)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </GlassPanel>
            <GlassPanel className="p-3.5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="m-0 text-sm font-bold">Income register</h3>
                  <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                    Folio charges + fiscal docs · reconcile to bank inflows
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={exportIncome}>
                  <Download className="mr-1 size-3.5" /> CSV
                </Button>
              </div>
              {income.length === 0 ? (
                <EmptyState title="No income in period" description="Widen dates or clear filters." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Ref</th>
                        <th className="px-3 py-2">Party</th>
                        <th className="px-3 py-2">Source</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2 text-right">Paid</th>
                        <th className="px-3 py-2 text-right">Balance</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--hos-line)]">
                      {income.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2 font-mono text-[11px]">{r.date}</td>
                          <td className="px-3 py-2 font-mono font-semibold text-[var(--hos-primary)]">
                            {r.ref}
                          </td>
                          <td className="px-3 py-2 font-semibold">{r.party}</td>
                          <td className="px-3 py-2">
                            <Badge tone="muted">{r.source}</Badge>
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{formatNu(r.amount)}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatNu(r.paid)}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">
                            {formatNu(r.balance)}
                          </td>
                          <td className="px-3 py-2">
                            <Badge
                              tone={
                                r.status === "paid"
                                  ? "success"
                                  : r.status === "partial"
                                    ? "vip"
                                    : "danger"
                              }
                            >
                              {r.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassPanel>
          </div>
        ) : null}

        {tab === "expense" ? (
          <div className="flex flex-col gap-3">
            <GlassPanel className="p-3.5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Expenses</div>
                  <div className="mt-1 text-lg font-bold tabular-nums">
                    {formatNu(expenseGlance.expense)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Bills</div>
                  <div className="mt-1 text-lg font-bold tabular-nums">{expenseGlance.count}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--hos-ink-3)]">Categories</div>
                  <div className="mt-1 text-lg font-bold tabular-nums">
                    {expenseGlance.categories.length}
                  </div>
                </div>
              </div>
              {expenseGlance.months.length > 0 ? (
                <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5">
                  {expenseGlance.months.map((m) => (
                    <div
                      key={m.key}
                      className="shrink-0 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
                    >
                      <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                        {m.label}
                      </div>
                      <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
                        {formatNu(m.amount)}
                      </div>
                      <div className="text-[10px] text-[var(--hos-ink-3)]">{m.count} bills</div>
                    </div>
                  ))}
                </div>
              ) : null}
              {expenseGlance.categories.length > 0 ? (
                <ul className="m-0 mt-3 list-none space-y-1.5 p-0">
                  {expenseGlance.categories.slice(0, 6).map((c) => {
                    const pct = expenseGlance.expense
                      ? Math.round((c.amount / expenseGlance.expense) * 100)
                      : 0;
                    return (
                      <li key={c.category} className="text-xs">
                        <div className="mb-0.5 flex justify-between gap-2">
                          <span className="capitalize text-[var(--hos-ink-2)]">
                            {c.category.replaceAll("_", " ")}
                          </span>
                          <span className="font-mono tabular-nums">{formatNu(c.amount)}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-[rgba(15,23,42,0.08)]">
                          <div
                            className="h-full bg-[var(--hos-brass)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </GlassPanel>
            <GlassPanel className="p-3.5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="m-0 text-sm font-bold">Expense register</h3>
                  <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                    Purchase bills · journal nos · payment mode
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" asChild>
                    <Link to="/purchases">Purchases</Link>
                  </Button>
                  <Button size="sm" variant="secondary" onClick={exportExpenses}>
                    <Download className="mr-1 size-3.5" /> CSV
                  </Button>
                </div>
              </div>
              {expenses.length === 0 ? (
                <EmptyState title="No expenses in period" description="Post purchase bills or widen dates." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Journal / bill</th>
                        <th className="px-3 py-2">Supplier</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2">Mode</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--hos-line)]">
                      {expenses.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2 font-mono text-[11px]">{r.date}</td>
                          <td className="px-3 py-2 font-mono font-semibold">{r.ref}</td>
                          <td className="px-3 py-2 font-semibold">{r.party}</td>
                          <td className="px-3 py-2 capitalize">{r.category.replaceAll("_", " ")}</td>
                          <td className="px-3 py-2">
                            <Badge tone="muted">{r.paymentMode}</Badge>
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">
                            {formatNu(r.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassPanel>
          </div>
        ) : null}

        {tab === "recon" ? (
          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            <GlassPanel className="p-4">
              <h3 className="m-0 text-sm font-bold">Bank recon summary</h3>
              <dl className="mt-3 grid gap-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-[var(--hos-ink-3)]">Lines</dt>
                  <dd className="font-mono font-semibold">{recon.totalLines}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--hos-ink-3)]">Matched</dt>
                  <dd className="font-mono text-[var(--hos-emerald)]">{recon.matched}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--hos-ink-3)]">Open</dt>
                  <dd className="font-mono text-[var(--hos-ruby)]">{recon.open}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--hos-ink-3)]">Open in</dt>
                  <dd className="font-mono">{formatNu(recon.openIn)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--hos-ink-3)]">Open out</dt>
                  <dd className="font-mono">{formatNu(recon.openOut)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--hos-ink-3)]">Match %</dt>
                  <dd className="font-mono font-bold">{recon.matchPct}%</dd>
                </div>
              </dl>
              <Button className="mt-4 w-full" size="sm" asChild>
                <Link to="/bank-recon">Open full recon workspace</Link>
              </Button>
            </GlassPanel>
            <GlassPanel className="p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="m-0 text-sm font-bold">Statement lines</h3>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const res = exportCsv(
                      `bank-recon-${from}_${to}.csv`,
                      ["Date", "Bank", "Description", "Dir", "Amount", "Status"],
                      bankLines.map((l) => [
                        l.txnDate,
                        l.bankCode,
                        l.description,
                        l.direction,
                        String(l.amountBtn),
                        l.status,
                      ]),
                    );
                    toast.success(`Exported ${res.rows} bank lines`);
                  }}
                >
                  <Download className="mr-1 size-3.5" /> CSV
                </Button>
              </div>
              {bankLines.length === 0 ? (
                <EmptyState title="No bank lines" description="Paste a statement on Bank Recon." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Bank</th>
                        <th className="px-3 py-2">Description</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--hos-line)]">
                      {bankLines.map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2 font-mono text-[11px]">{l.txnDate}</td>
                          <td className="px-3 py-2 uppercase">{l.bankCode}</td>
                          <td className="px-3 py-2">{l.description}</td>
                          <td
                            className={`px-3 py-2 text-right font-mono font-semibold ${
                              l.direction === "in"
                                ? "text-[var(--hos-emerald)]"
                                : "text-[var(--hos-ruby)]"
                            }`}
                          >
                            {l.direction === "in" ? "+" : "−"}
                            {formatNu(l.amountBtn)}
                          </td>
                          <td className="px-3 py-2">
                            <Badge tone={l.status === "matched" ? "success" : "vip"}>
                              {l.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassPanel>
          </div>
        ) : null}

        {tab === "pl" ? (
          <GlassPanel className="p-4">
            {books ? (
              <ProfitLossTab books={books} />
            ) : (
              <EmptyState
                title={booksErr ? "Could not load live P&L" : "Loading live P&L…"}
                description={booksErr ?? "Fetching server-backed Profit & Loss from Postgres."}
              />
            )}
          </GlassPanel>
        ) : null}

        {tab === "bs" ? (
          <GlassPanel className="p-4">
            {books ? (
              <BalanceSheetTab books={books} />
            ) : (
              <EmptyState
                title={booksErr ? "Could not load Balance Sheet" : "Loading Balance Sheet…"}
                description={booksErr ?? "Fetching server-backed Balance Sheet from Postgres."}
              />
            )}
          </GlassPanel>
        ) : null}

        {tab === "tb" ? (
          <GlassPanel className="p-4">
            {books ? (
              <TrialBalanceTab books={books} />
            ) : (
              <EmptyState
                title={booksErr ? "Could not load Trial Balance" : "Loading Trial Balance…"}
                description={booksErr ?? "Fetching server-backed Trial Balance from Postgres."}
              />
            )}
          </GlassPanel>
        ) : null}

        {tab === "bit" ? (
          <GlassPanel className="p-4">
            <BitFilingTab books={books} from={from} to={to} />
          </GlassPanel>
        ) : null}

        {tab === "fiscal" ? (
          <GlassPanel className="p-3.5">
            <div className="mb-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  const d = issueFiscal({
                    kind: "PSBN",
                    party: "Walk-in Guest",
                    partyType: "guest",
                    amount: 12100,
                  });
                  toast.success(`${d.docNo} issued`);
                }}
              >
                Issue PSBN
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const d = issueFiscal({
                    kind: "INV",
                    party: "Yangphel Adventure Travel",
                    partyType: "agent",
                    amount: 50000,
                  });
                  toast.success(`${d.docNo} issued`);
                }}
              >
                Issue INV
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (selectedIds.size === 0) {
                    toast.error("Select fiscal rows first");
                    return;
                  }
                  toast.success(`Bulk print · ${selectedIds.size} docs`);
                  window.setTimeout(() => window.print(), 100);
                }}
              >
                <Printer className="mr-1 size-3.5" /> Print selected
              </Button>
            </div>
            {filteredDocs.length === 0 ? (
              <EmptyState title="No fiscal documents" description="Issue PSBN/INV or change filters." />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                      <th className="w-8 px-2 py-2" />
                      <th className="px-3 py-2">Doc</th>
                      <th className="px-3 py-2">Party</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hos-line)]">
                    {filteredDocs.map((d) => (
                      <tr key={d.id}>
                        <td className="px-2 py-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(d.id)}
                            onChange={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(d.id)) next.delete(d.id);
                                else next.add(d.id);
                                return next;
                              })
                            }
                          />
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-[var(--hos-primary)]">
                          {d.docNo}
                        </td>
                        <td className="px-3 py-2 font-semibold">{d.party}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatNu(d.amount)}</td>
                        <td className="px-3 py-2">
                          <Badge
                            tone={
                              d.status === "void" || d.status === "superseded"
                                ? "danger"
                                : d.settlementStatus === "paid"
                                  ? "success"
                                  : "default"
                            }
                          >
                            {d.status === "void" || d.status === "superseded"
                              ? d.status
                              : d.settlementStatus}
                          </Badge>
                        </td>
                        <td className="px-3 py-2">
                          {d.status === "issued" && d.kind !== "RCP" ? (
                            <div className="flex flex-wrap gap-1">
                              {d.settlementStatus !== "paid" ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  data-testid={`fiscal-record-payment-${d.id}`}
                                  onClick={() => {
                                    const ref = window.prompt(
                                      "Bank / cash reference (UTR, slip no.)",
                                      "BNB-WIRE-",
                                    );
                                    if (ref == null) return;
                                    const tenderRaw = window.prompt(
                                      "Tender: cash | bank | card | mbob",
                                      "bank",
                                    );
                                    const tender = (
                                      tenderRaw === "cash" ||
                                      tenderRaw === "card" ||
                                      tenderRaw === "mbob" ||
                                      tenderRaw === "bank"
                                        ? tenderRaw
                                        : "bank"
                                    ) as "cash" | "bank" | "card" | "mbob";
                                    const res = settleFiscalWithReceipt({
                                      id: d.id,
                                      tender,
                                      externalRef: ref.trim() || undefined,
                                    });
                                    if (!res.ok) toast.error(res.error);
                                    else {
                                      toast.success(`${d.docNo} settled`, {
                                        description: `RCP ${res.rcpDocNo}`,
                                      });
                                    }
                                  }}
                                >
                                  Record payment
                                </Button>
                              ) : null}
                              <Button
                                size="sm"
                                variant="ghost"
                                data-testid={`fiscal-void-reissue-${d.id}`}
                                onClick={() => {
                                  const reason = window.prompt(
                                    "Void / reissue reason (RRCO — original serial kept)",
                                    "Correction",
                                  );
                                  if (!reason?.trim()) return;
                                  const res = reissueFiscalDoc(d.id, reason.trim());
                                  if (!res.ok) toast.error(res.error);
                                  else {
                                    toast.success(`Reissued ${res.doc.docNo}`, {
                                      description: `Prior ${res.priorDocNo} void/superseded`,
                                    });
                                  }
                                }}
                              >
                                Edit (void+reissue)
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  const reason = window.prompt(
                                    "Void reason (serial retained in sales)",
                                  );
                                  if (!reason?.trim()) return;
                                  const res = voidFiscalDoc(d.id, reason.trim());
                                  if (!res.ok) toast.error(res.error);
                                  else toast.success(`${d.docNo} voided`);
                                }}
                              >
                                Void
                              </Button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassPanel>
        ) : null}

        {tab === "till" ? (
          <GlassPanel className="p-4">
            <h3 className="m-0 text-sm font-bold">Till &amp; deposits</h3>
            <p className="mt-1 text-[11px] text-[var(--hos-ink-3)]">
              Open shift {openShift ? openShift.cashier : "—"} · float{" "}
              {formatNu(openShift?.openingFloat ?? tillBalance)}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-medium">
                Cash count
                <input
                  type="number"
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value) || 0)}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 font-mono"
                />
              </label>
              <div className="flex items-end">
                <Button
                  size="sm"
                  onClick={() =>
                    start(() => {
                      const shift = closeTillShift(count);
                      toast.success("Shift closed", {
                        description: `Variance ${formatNu(shift.variance ?? 0)}`,
                      });
                    })
                  }
                >
                  Close shift
                </Button>
              </div>
              <label className="grid gap-1 text-xs font-medium">
                Deposit amount
                <input
                  type="number"
                  value={depAmt}
                  onChange={(e) => setDepAmt(Number(e.target.value) || 0)}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 font-mono"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium">
                Deposit ref
                <input
                  value={depRef}
                  onChange={(e) => setDepRef(e.target.value)}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
                />
              </label>
            </div>
            <Button
              className="mt-3"
              size="sm"
              variant="secondary"
              onClick={() => {
                const sid = openShift?.id ?? shifts[0]?.id;
                if (!sid) {
                  toast.error("No shift to match");
                  return;
                }
                matchDeposit(depAmt, depRef, sid);
                toast.success("Deposit matched to shift");
              }}
            >
              Match bank deposit
            </Button>
            <div className="mt-4 text-[11px] text-[var(--hos-ink-3)]">
              Deposits logged: {deposits.length}
            </div>
          </GlassPanel>
        ) : null}
      </div>
    </ModuleFrame>
  );
}
