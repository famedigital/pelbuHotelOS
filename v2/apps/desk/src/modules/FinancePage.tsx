import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, EmptyState, SheetFrame, SheetGrid, SheetMoreMenu, SheetRibbon } from "@hos-v2/ui";
import { formatNu, useFrontOfficeStore } from "../lib/front-office-store";
import { useEnterpriseOpsStore } from "../lib/enterprise-ops-store";
import { useExtrasStore } from "../lib/extras-store";
import { useFiscalStore } from "../lib/fiscal-store";
import { defaultPeriod, exportCsv } from "../lib/finance-reports";
import { fetchBooks } from "../lib/finance-books-api";
import { fetchProcurementBills, type ProcurementBillRow } from "../lib/procurement-remote";
import type { HotelBooks } from "@hos-v2/domain";
import type { DayBookRow } from "../lib/finance-books-api";
import { BalanceSheetTab, DayBookTab, ProfitLossTab, TrialBalanceTab } from "./finance/BooksTabs";
import { BitFilingTab } from "./finance/BitFilingTab";
import { ExpenseTab } from "./finance/ExpenseTab";
import { IncomeTab } from "./finance/IncomeTab";
import { BillsReceivablePayableDesk } from "./BillsReceivablePayableDesk";

type FinTab =
  | "overview"
  | "income"
  | "expense"
  | "recon"
  | "day"
  | "pl"
  | "bs"
  | "tb"
  | "bit"
  | "fiscal"
  | "bills"
  | "till";

const TABS: Array<{ id: FinTab; label: string }> = [
  { id: "overview", label: "Hub" },
  { id: "income", label: "Income" },
  { id: "expense", label: "Expenses" },
  { id: "day", label: "Day book" },
  { id: "recon", label: "Bank recon" },
  { id: "pl", label: "P&L" },
  { id: "bs", label: "Balance sheet" },
  { id: "tb", label: "Trial balance" },
  { id: "bills", label: "Bills R / P" },
  { id: "bit", label: "BIT" },
  { id: "fiscal", label: "Fiscal" },
  { id: "till", label: "Till" },
];

function parseTab(raw: string | null): FinTab {
  return TABS.some((t) => t.id === raw) ? (raw as FinTab) : "overview";
}

export function FinancePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const period0 = defaultPeriod();
  const [tab, setTabState] = useState<FinTab>(() => parseTab(params.get("tab")));
  const [from, setFrom] = useState(period0.from);
  const [to, setTo] = useState(period0.to);
  const [books, setBooks] = useState<HotelBooks | null>(null);
  const [dayBook, setDayBook] = useState<DayBookRow[]>([]);
  const [booksErr, setBooksErr] = useState<string | null>(null);
  const [purchases, setPurchases] = useState<ProcurementBillRow[]>([]);
  const docs = useExtrasStore((s) => s.fiscalDocs);
  const bankLines = useEnterpriseOpsStore((s) => s.bankLines);
  const tillBalance = useFiscalStore((s) => s.tillBalance);
  const stays = useFrontOfficeStore((s) => s.stays);

  const setTab = (next: FinTab) => {
    setTabState(next);
    setParams(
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
    setTabState(parseTab(params.get("tab")));
  }, [params]);

  const reloadBooks = () => {
    setBooksErr(null);
    void fetchBooks(from, to)
      .then((res) => {
        setBooks(res.books);
        setDayBook(res.dayBook);
      })
      .catch((e: unknown) => {
        setBooks(null);
        setDayBook([]);
        const raw = e instanceof Error ? e.message : "Could not load live books";
        let message = raw;
        try {
          const parsed = JSON.parse(raw) as { error?: unknown };
          if (typeof parsed.error === "string" && parsed.error.trim()) {
            message =
              parsed.error === "DATABASE_REQUIRED"
                ? "Live books need the hotel database"
                : parsed.error;
          }
        } catch (parseErr) {
          console.error("[finance] books error parse failed", parseErr);
        }
        setBooksErr(message);
      });
  };

  useEffect(() => {
    reloadBooks();
    void fetchProcurementBills(from, to)
      .then(setPurchases)
      .catch((e: unknown) => {
        console.error("[finance] purchase register failed", e);
        setPurchases([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const purchaseTotal = purchases.reduce((s, p) => s + p.grandTotalBtn, 0);
  const inHouseDue = stays
    .filter((s) => s.status === "checked_in")
    .length;

  const workspaces = useMemo(
    () => [
      { tab: "day" as const, title: "Day book", hint: "Payments, sales, purchases, expenses, vouchers" },
      { tab: "income" as const, title: "Income", hint: "Folio charges and tax invoices" },
      { tab: "expense" as const, title: "Expenses", hint: "Record spend and see purchase bills" },
      { tab: "bills" as const, title: "Receivables & payables", hint: "Agent bills and supplier AP" },
      { tab: "recon" as const, title: "Bank recon", hint: "Statement lines and matching" },
      { tab: "pl" as const, title: "Books", hint: "P&L, balance sheet, trial balance" },
    ],
    [],
  );

  return (
    <SheetFrame>
      <SheetRibbon
        title="Finance"
        tabs={TABS}
        tab={tab}
        onTab={(id) => setTab(id as FinTab)}
        find={
          <>
            <label className="sr-only" htmlFor="finance-from">
              From
            </label>
            <input id="finance-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <label className="sr-only" htmlFor="finance-to">
              To
            </label>
            <input id="finance-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </>
        }
        totals={`Purchases ${formatNu(purchaseTotal)} · Till ${formatNu(tillBalance)}`}
        more={
          <SheetMoreMenu
            items={[
              { id: "gst", label: "GST Hub", onSelect: () => navigate("/gst") },
              { id: "purchases", label: "Purchase register", onSelect: () => navigate("/purchases") },
            ]}
          />
        }
      />
      <SheetGrid>
        <div className="hos-sheet-scroll">
          {tab === "overview" ? (
            <table>
              <thead>
                <tr>
                  <th>Register</th>
                  <th>What it shows</th>
                </tr>
              </thead>
              <tbody>
                {workspaces.map((w) => (
                  <tr key={w.tab} className="hos-sheet-row" data-clickable="true" onClick={() => setTab(w.tab)}>
                    <td className="font-semibold">{w.title}</td>
                    <td className="text-[var(--hos-ink-2)]">{w.hint}</td>
                  </tr>
                ))}
                <tr className="hos-sheet-row" data-clickable="true" onClick={() => navigate("/purchases")}>
                  <td className="font-semibold">Purchase register</td>
                  <td className="text-[var(--hos-ink-2)]">{purchases.length} bills · {formatNu(purchaseTotal)}</td>
                </tr>
                <tr className="hos-sheet-row" data-clickable="true" onClick={() => navigate("/gst")}>
                  <td className="font-semibold">GST filing</td>
                  <td className="text-[var(--hos-ink-2)]">Monthly DRC return · input from purchases</td>
                </tr>
                <tr>
                  <td className="font-semibold">Books now</td>
                  <td className="text-[var(--hos-ink-2)]">
                    In-house stays {inHouseDue} · Net {books ? formatNu(books.net) : booksErr ?? "Loading books…"}
                  </td>
                </tr>
              </tbody>
            </table>
          ) : null}

          {tab === "income" ? <IncomeTab from={from} to={to} /> : null}

          {tab === "expense" ? (
            <div className="flex h-full min-h-0 flex-col gap-3">
              <div className="min-h-0 flex-1 overflow-hidden">
                <ExpenseTab from={from} to={to} onPosted={reloadBooks} />
              </div>
              <div className="max-h-[28%] shrink-0 overflow-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                <div className="flex items-center justify-between px-3 py-2">
                  <h3 className="m-0 text-xs font-bold">Purchase bills in this period</h3>
                  <Link to="/purchases" className="text-[11px] font-semibold text-[var(--hos-primary)]">Open register</Link>
                </div>
                {purchases.length === 0 ? (
                  <p className="px-3 pb-3 text-xs text-[var(--hos-ink-3)]">No purchase bills. Post them on Purchases.</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-y border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Bill</th>
                        <th className="px-3 py-2">Supplier</th>
                        <th className="px-3 py-2">Mode</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchases.map((p) => (
                        <tr key={p.id} className="border-b border-[var(--hos-line)]">
                          <td className="px-3 py-1.5 font-mono">{p.billDate}</td>
                          <td className="px-3 py-1.5 font-mono">{p.billNo}</td>
                          <td className="px-3 py-1.5">{p.supplierName}</td>
                          <td className="px-3 py-1.5">{p.paymentMode}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatNu(p.grandTotalBtn)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : null}

          {tab === "day" ? (
            books ? <DayBookTab rows={dayBook} from={from} to={to} /> : <EmptyState title={booksErr ?? "Loading day book…"} description="Server day book for this period." />
          ) : null}

          {tab === "pl" ? (books ? <ProfitLossTab books={books} /> : <EmptyState title={booksErr ?? "Loading P&L…"} description="Live books from Postgres." />) : null}
          {tab === "bs" ? (books ? <BalanceSheetTab books={books} /> : <EmptyState title={booksErr ?? "Loading balance sheet…"} description="Live books from Postgres." />) : null}
          {tab === "tb" ? (books ? <TrialBalanceTab books={books} /> : <EmptyState title={booksErr ?? "Loading trial balance…"} description="Live books from Postgres." />) : null}
          {tab === "bit" ? <BitFilingTab books={books} from={from} to={to} /> : null}
          {tab === "bills" ? (
            <div className="h-full min-h-0">
              <BillsReceivablePayableDesk />
            </div>
          ) : null}

          {tab === "recon" ? (
            <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
              <div className="flex items-center justify-between px-3 py-2">
                <h3 className="m-0 text-xs font-bold">Bank statement lines</h3>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={bankLines.length === 0}
                    onClick={() => {
                      const res = exportCsv(
                        `bank-recon-${from}_${to}.csv`,
                        ["Date", "Bank", "Description", "Dir", "Amount", "Status"],
                        bankLines.map((l) => [l.txnDate, l.bankCode, l.description, l.direction, String(l.amountBtn), l.status]),
                      );
                      toast.success(`Exported ${res.rows} bank lines`);
                    }}
                  >
                    <Download className="mr-1 size-3.5" /> CSV
                  </Button>
                  <Button size="sm" asChild>
                    <Link to="/bank-recon">Match workspace</Link>
                  </Button>
                </div>
              </div>
              {bankLines.length === 0 ? (
                <EmptyState title="No bank lines" description="Paste a statement on Bank Recon." />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-y border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Bank</th>
                      <th className="px-3 py-2">Description</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bankLines
                      .filter((l) => l.txnDate >= from && l.txnDate <= to)
                      .map((l) => (
                        <tr key={l.id} className="border-b border-[var(--hos-line)]">
                          <td className="px-3 py-1.5 font-mono">{l.txnDate}</td>
                          <td className="px-3 py-1.5 uppercase">{l.bankCode}</td>
                          <td className="px-3 py-1.5">{l.description}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatNu(l.amountBtn)}</td>
                          <td className="px-3 py-1.5"><Badge tone={l.status === "matched" ? "success" : "vip"}>{l.status}</Badge></td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : null}

          {tab === "fiscal" ? (
            <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
              <div className="px-3 py-2 text-xs font-bold">Fiscal documents</div>
              {docs.length === 0 ? (
                <EmptyState title="No fiscal documents" description="Issue invoices from the stay folio." />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-y border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                      <th className="px-3 py-2">Doc</th>
                      <th className="px-3 py-2">Party</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs
                      .filter((d) => d.at.slice(0, 10) >= from && d.at.slice(0, 10) <= to)
                      .map((d) => (
                        <tr key={d.id} className="border-b border-[var(--hos-line)]">
                          <td className="px-3 py-1.5 font-mono font-semibold">{d.docNo}</td>
                          <td className="px-3 py-1.5">{d.party}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatNu(d.amount)}</td>
                          <td className="px-3 py-1.5">{d.status === "issued" ? d.settlementStatus : d.status}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : null}

          {tab === "till" ? (
            <table>
              <thead>
                <tr>
                  <th>Till</th>
                  <th className="text-right">Balance</th>
                  <th>Next</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Live cash drawer</td>
                  <td className="text-right font-semibold tabular-nums">{formatNu(tillBalance)}</td>
                  <td>
                    <Link to="/purchases/ops" className="font-semibold text-[var(--hos-primary)]">
                      Open CFM & drawer
                    </Link>
                  </td>
                </tr>
              </tbody>
            </table>
          ) : null}
        </div>
      </SheetGrid>
    </SheetFrame>
  );
}
