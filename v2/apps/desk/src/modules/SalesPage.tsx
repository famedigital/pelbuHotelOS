import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button, DeskSidebar, EmptyState, SheetFrame, SheetGrid, SheetMoreMenu, SheetRibbon } from "@hos-v2/ui";
import { properAgentDirectory } from "@hos-v2/domain";
import { runCommandRaw, sessionPropertyId } from "../lib/api";
import { fetchAllPages } from "../lib/paged-select";
import { formatNu, useFrontOfficeStore } from "../lib/front-office-store";
import { useCommercialStore } from "../lib/commercial-store";
import { hydratePartnersRemote } from "../lib/partners-remote";
import { exportCsv } from "../lib/finance-reports";
import {
  boundsForHorizon,
  minNumMatch,
  textMatch,
  thimphuDay,
  type RegisterHorizon,
} from "../lib/register-range";
import {
  bookingIdOf,
  buildSalesAgentRows,
  posOrdersForStays,
  preferredStayForHub,
  salesBillStayMeta,
  stayForPosOrder,
  staysForSalesAgent,
  type SalesStaySlice,
} from "../lib/sales-agent-desk";
import { reprintPosBill } from "./pos-hosp/RecentBillsSheet";

type PosOrderDbRow = {
  id: string;
  status: string;
  sale_path?: string | null;
  table_label?: string | null;
  invoice_no?: string | null;
  business_date?: string | null;
  booking_id?: string | null;
  net_amount?: string | number | null;
  sc_amount?: string | number | null;
  gst_amount?: string | number | null;
  total_amount?: string | number | null;
  settled_at?: string | null;
  created_at?: string | null;
  line_count?: number | null;
  tenders?: string | null;
};

type SaleDetail = {
  id: string;
  status: string;
  invoiceNo: string | null;
  tableLabel: string | null;
  salePath: string | null;
  businessDate: string | null;
  bookingId?: string | null;
  net: number;
  sc: number;
  gst: number;
  total: number;
  lines: Array<{ name: string; qty: number; netUnit: number }>;
  payments: Array<{ tender: string; amount: number }>;
};

type SalesView = "bills" | "agents";

const HORIZONS: Array<{ id: Exclude<RegisterHorizon, "custom">; label: string }> = [
  { id: "today", label: "Today" },
  { id: "week", label: "7D" },
  { id: "month", label: "Month" },
  { id: "all", label: "All" },
];

const MOPS = [
  { id: "all", label: "All" },
  { id: "cash", label: "Cash" },
  { id: "rma_qr", label: "mBoB / QR" },
  { id: "card", label: "Card" },
  { id: "room_charge", label: "Room" },
  { id: "city_ledger", label: "Credit" },
] as const;

function mopMatch(tenders: string | null | undefined, mop: string): boolean {
  if (mop === "all") return true;
  return String(tenders ?? "")
    .toLowerCase()
    .includes(mop.toLowerCase());
}

function toStaySlice(s: {
  id: string;
  apiBookingId?: string;
  agentId?: string | null;
  agencyName?: string | null;
  guestName: string;
  confirmationNo: string;
  roomNumber: string | null;
  checkIn: string;
  checkOut: string;
  status: string;
}): SalesStaySlice {
  return {
    id: s.id,
    apiBookingId: s.apiBookingId,
    agentId: s.agentId ?? null,
    agencyName: s.agencyName ?? null,
    guestName: s.guestName,
    confirmationNo: s.confirmationNo,
    roomNumber: s.roomNumber,
    checkIn: s.checkIn,
    checkOut: s.checkOut,
    status: s.status,
  };
}

export function SalesPage() {
  const today = thimphuDay();
  const month = boundsForHorizon("month", today);
  const [view, setView] = useState<SalesView>("bills");
  const [horizon, setHorizon] = useState<RegisterHorizon>("month");
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [query, setQuery] = useState("");
  const [mop, setMop] = useState<(typeof MOPS)[number]["id"]>("all");
  const [colInv, setColInv] = useState("");
  const [colTable, setColTable] = useState("");
  const [colTotalMin, setColTotalMin] = useState("");
  const [rows, setRows] = useState<PosOrderDbRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<SaleDetail | null>(null);
  const [openBusy, setOpenBusy] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);

  const stays = useFrontOfficeStore((s) => s.stays);
  const hydrateFromApi = useFrontOfficeStore((s) => s.hydrateFromApi);
  const openStay = useFrontOfficeStore((s) => s.openStay);
  const vaultAgents = useCommercialStore((s) => s.agents);
  const agentsLoaded = useCommercialStore((s) => s.agentsLoaded);
  const agentsError = useCommercialStore((s) => s.agentsError);
  const agents = useMemo(() => properAgentDirectory(vaultAgents), [vaultAgents]);

  const staySlices = useMemo(() => stays.map(toStaySlice), [stays]);

  const load = useCallback(() => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      setRows([]);
      setError("No active property selected.");
      return;
    }
    start(async () => {
      setError(null);
      try {
        const orders = await fetchAllPages<PosOrderDbRow>(async (offset, limit) => {
          const res = await runCommandRaw<{ orders: PosOrderDbRow[] }>("pos.sales.list", {
            propertyId,
            from: from || undefined,
            to: to || undefined,
            limit,
            offset,
          });
          if (!res.ok) throw new Error(res.error);
          return (res.data.orders ?? []).map((o) => ({
            ...o,
            booking_id: bookingIdOf(o.booking_id) || null,
          }));
        });
        setRows(orders);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        setRows([]);
        toast.error("Could not load POS sales", { description: msg });
      }
    });
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (stays.length === 0) {
      void hydrateFromApi().then((res) => {
        if (!res.ok) console.warn("[sales] FO hydrate deferred", res.error);
      });
    }
    if (!agentsLoaded) {
      void hydratePartnersRemote().then((res) => {
        if (!res.ok) console.warn("[sales] agents hydrate deferred", res.error);
      });
    }
  }, [stays.length, agentsLoaded, hydrateFromApi]);

  const applyHorizon = (next: Exclude<RegisterHorizon, "custom">) => {
    const b = boundsForHorizon(next, today);
    setHorizon(next);
    setFrom(b.from);
    setTo(b.to);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (r.status !== "settled" && r.status !== "void") return false;
      const meta = salesBillStayMeta(
        {
          id: r.id,
          booking_id: r.booking_id,
          table_label: r.table_label,
          sale_path: r.sale_path,
          business_date: r.business_date,
          status: r.status,
          tenders: r.tenders,
        },
        staySlices,
      );
      if (
        q &&
        !(r.invoice_no ?? "").toLowerCase().includes(q) &&
        !(r.table_label ?? "").toLowerCase().includes(q) &&
        !r.id.toLowerCase().includes(q) &&
        !String(r.tenders ?? "")
          .toLowerCase()
          .includes(q) &&
        !(meta.roomNumber ?? "").toLowerCase().includes(q) &&
        !(meta.agentName ?? "").toLowerCase().includes(q) &&
        !(meta.guestName ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      if (!textMatch(`${r.invoice_no ?? ""} ${r.id}`, colInv)) return false;
      if (!textMatch(`${r.table_label ?? ""} ${r.sale_path ?? ""} ${meta.roomNumber ?? ""} ${meta.agentName ?? ""}`, colTable)) return false;
      if (!minNumMatch(Number(r.total_amount ?? 0), colTotalMin)) return false;
      if (!mopMatch(r.tenders, mop)) return false;
      return true;
    });
  }, [rows, query, colInv, colTable, colTotalMin, mop, staySlices]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => {
        if (r.status === "void") return acc;
        acc.count += 1;
        acc.net += Number(r.net_amount ?? 0);
        acc.tax += Number(r.sc_amount ?? 0) + Number(r.gst_amount ?? 0);
        acc.gross += Number(r.total_amount ?? 0);
        return acc;
      },
      { count: 0, net: 0, tax: 0, gross: 0 },
    );
  }, [filtered]);

  const settledRows = useMemo(
    () => rows.filter((r) => r.status === "settled" || r.status === "void"),
    [rows],
  );

  const agentRows = useMemo(
    () =>
      buildSalesAgentRows({
        agents,
        stays: staySlices,
        orders: settledRows,
        from,
        to,
        query: view === "agents" ? query : "",
      }),
    [agents, staySlices, settledRows, from, to, query, view],
  );

  const selectedAgent = agentRows.find((a) => a.id === selectedAgentId) ?? agents.find((a) => a.id === selectedAgentId) ?? null;
  const selectedStays = useMemo(
    () => (selectedAgent ? staysForSalesAgent(staySlices, selectedAgent, from, to) : []),
    [selectedAgent, staySlices, from, to],
  );
  const selectedPos = useMemo(
    () => posOrdersForStays(settledRows, selectedStays),
    [settledRows, selectedStays],
  );
  const selectedPosGross = useMemo(
    () =>
      selectedPos.reduce((sum, o) => {
        if (o.status === "void") return sum;
        const row = rows.find((r) => r.id === o.id);
        return sum + Number(row?.total_amount ?? 0);
      }, 0),
    [selectedPos, rows],
  );

  const openAgentStayHub = (agentId: string) => {
    setSelectedAgentId(agentId);
    setOpen(null);
    const agent = agents.find((a) => a.id === agentId);
    if (!agent) return;
    const mine = staysForSalesAgent(staySlices, agent, from, to);
    const hub = preferredStayForHub(mine);
    if (!hub) {
      toast.info("No stay for this agent in the date range");
      return;
    }
    openStay(hub.id);
  };

  const exportRows = () => {
    if (view === "agents") {
      if (agentRows.length === 0) {
        toast.info("No agents to export");
        return;
      }
      const res = exportCsv(
        `pos-sales-agents-${from || "all"}-to-${to || "all"}.csv`,
        ["agent", "code", "stays", "in_house", "pos_bills"],
        agentRows.map((r) => [r.name, r.code, String(r.stays), String(r.inHouse), String(r.posBills)]),
      );
      toast.success("Exported agent sales CSV", { description: `${res.rows} rows` });
      return;
    }
    if (filtered.length === 0) {
      toast.info("No rows to export");
      return;
    }
    const res = exportCsv(
      `pos-sales-${from || "all"}-to-${to || "all"}.csv`,
      ["invoice_no", "business_date", "room_no", "agent", "table_label", "sale_path", "tenders", "status", "net_btn", "sc_btn", "gst_btn", "total_btn"],
      filtered.map((r) => {
        const meta = salesBillStayMeta(
          {
            id: r.id,
            booking_id: r.booking_id,
            table_label: r.table_label,
            sale_path: r.sale_path,
            business_date: r.business_date,
            status: r.status,
            tenders: r.tenders,
          },
          staySlices,
        );
        return [
          r.invoice_no ?? "",
          r.business_date ?? "",
          meta.roomNumber ?? "",
          meta.agentName ?? "",
          r.table_label ?? "",
          r.sale_path ?? "counter",
          r.tenders ?? "",
          r.status,
          Number(r.net_amount ?? 0).toFixed(2),
          Number(r.sc_amount ?? 0).toFixed(2),
          Number(r.gst_amount ?? 0).toFixed(2),
          Number(r.total_amount ?? 0).toFixed(2),
        ];
      }),
    );
    toast.success("Exported POS sales CSV", { description: `${res.rows} rows` });
  };

  const openBill = (id: string) => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      toast.error("No active property selected.");
      return;
    }
    setOpenBusy(true);
    void runCommandRaw<{ order: SaleDetail }>("pos.sales.get", { propertyId, orderId: id })
      .then((res) => {
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setOpen(res.data.order);
      })
      .catch((err: unknown) => {
        console.error("[sales] bill open failed", err);
        toast.error(err instanceof Error ? err.message : "Could not open bill");
      })
      .finally(() => setOpenBusy(false));
  };

  const openStayForBill = (bill: SaleDetail) => {
    const bookingId = bookingIdOf(bill.bookingId);
    const fromId = staySlices.find(
      (s) => bookingId && (s.apiBookingId === bookingId || s.id === bookingId),
    );
    const fromOrder = stayForPosOrder(
      {
        id: bill.id,
        booking_id: bill.bookingId,
        table_label: bill.tableLabel,
        sale_path: bill.salePath,
        business_date: bill.businessDate,
        status: bill.status,
        tenders: bill.payments.map((p) => p.tender).join(" + "),
      },
      staySlices,
    );
    const hit = fromId ?? fromOrder;
    if (!hit) {
      toast.info("This POS bill is not linked to a stay");
      return;
    }
    openStay(hit.id);
  };

  const ribbonTotals =
    view === "agents"
      ? selectedAgent
        ? `${selectedAgent.name} · ${selectedStays.length} stays · ${selectedPos.length} POS bills · ${formatNu(selectedPosGross)}`
        : `${agentRows.length} agents · ${agentRows.reduce((n, a) => n + a.inHouse, 0)} in house`
      : `${totals.count} bills · Net ${formatNu(totals.net)} · SC+GST ${formatNu(totals.tax)} · Gross ${formatNu(totals.gross)}`;

  return (
    <SheetFrame>
      <SheetRibbon
        title="Sales"
        find={
          <>
            <button
              type="button"
              data-testid="sales-view-bills"
              className="rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-semibold"
              style={
                view === "bills"
                  ? { background: "var(--hos-primary)", color: "var(--hos-on-primary, #fff)" }
                  : undefined
              }
              onClick={() => {
                setView("bills");
                setQuery("");
              }}
            >
              Bills
            </button>
            <button
              type="button"
              data-testid="sales-view-agents"
              className="rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-semibold"
              style={
                view === "agents"
                  ? { background: "var(--hos-primary)", color: "var(--hos-on-primary, #fff)" }
                  : undefined
              }
              onClick={() => {
                setView("agents");
                setQuery("");
                setOpen(null);
              }}
            >
              Agents
            </button>
            {HORIZONS.map((h) => (
              <button
                key={h.id}
                type="button"
                className="rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-semibold"
                style={
                  horizon === h.id
                    ? { background: "var(--hos-primary)", color: "var(--hos-on-primary, #fff)" }
                    : undefined
                }
                onClick={() => applyHorizon(h.id)}
              >
                {h.label}
              </button>
            ))}
            <input
              type="date"
              aria-label="From"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setHorizon("custom");
              }}
            />
            <input
              type="date"
              aria-label="To"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setHorizon("custom");
              }}
            />
            <input
              aria-label={view === "agents" ? "Search agents" : "Search sales"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder={view === "agents" ? "Agent / code" : "Invoice / room / agent / tender"}
              className="min-w-[160px] flex-1"
            />
            {view === "bills"
              ? MOPS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-semibold"
                    style={
                      mop === m.id
                        ? { background: "var(--hos-primary)", color: "var(--hos-on-primary, #fff)" }
                        : undefined
                    }
                    onClick={() => setMop(m.id)}
                  >
                    {m.label}
                  </button>
                ))
              : null}
          </>
        }
        totals={ribbonTotals}
        more={
          <SheetMoreMenu
            items={[
              { id: "refresh", label: "Refresh", onSelect: load },
              {
                id: "excel",
                label: "Export Excel",
                onSelect: exportRows,
                disabled: view === "agents" ? agentRows.length === 0 : filtered.length === 0,
              },
              { id: "print", label: "Print", onSelect: () => window.print() },
            ]}
          />
        }
      />
      {error ? (
        <div className="rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-xs text-[var(--hos-ruby)]">{error}</div>
      ) : null}
      {view === "agents" && agentsError ? (
        <div className="rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-xs text-[var(--hos-ruby)]">{agentsError}</div>
      ) : null}
      <SheetGrid>
        <div className="flex min-h-0 flex-1 gap-2">
          <div className="hos-sheet-scroll relative min-h-0 min-w-0 flex-1">
            {view === "bills" ? (
              pending && rows.length === 0 ? (
                <p className="p-4 text-xs text-[var(--hos-ink-3)]">Loading sales…</p>
              ) : filtered.length === 0 ? (
                <EmptyState
                  title="No POS bills in range"
                  description="Settle a check at the Counter or widen the date filter."
                />
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>
                        Invoice
                        <input
                          aria-label="Filter invoice"
                          value={colInv}
                          onChange={(e) => setColInv(e.target.value)}
                          onKeyDown={(e) => e.key === "Escape" && setColInv("")}
                          placeholder="INV…"
                          className="mt-1 w-full"
                        />
                      </th>
                      <th>Date</th>
                      <th>Room</th>
                      <th>Agent</th>
                      <th>
                        Table / path
                        <input
                          aria-label="Filter table"
                          value={colTable}
                          onChange={(e) => setColTable(e.target.value)}
                          onKeyDown={(e) => e.key === "Escape" && setColTable("")}
                          placeholder="Table…"
                          className="mt-1 w-full"
                        />
                      </th>
                      <th>Payment</th>
                      <th className="text-right">Items</th>
                      <th className="text-right">SC + GST</th>
                      <th className="text-right">
                        Total
                        <input
                          aria-label="Min total"
                          value={colTotalMin}
                          onChange={(e) => setColTotalMin(e.target.value.replace(/[^\d.]/g, ""))}
                          onKeyDown={(e) => e.key === "Escape" && setColTotalMin("")}
                          placeholder="Min"
                          className="mt-1 w-full text-right"
                        />
                      </th>
                      <th>StayHub</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => {
                      const meta = salesBillStayMeta(
                        {
                          id: r.id,
                          booking_id: r.booking_id,
                          table_label: r.table_label,
                          sale_path: r.sale_path,
                          business_date: r.business_date,
                          status: r.status,
                          tenders: r.tenders,
                        },
                        staySlices,
                      );
                      return (
                      <tr
                        key={r.id}
                        className="hos-sheet-row"
                        data-clickable="true"
                        onClick={() => openBill(r.id)}
                      >
                        <td className="font-mono font-semibold">{r.invoice_no ?? `#${r.id.slice(0, 8)}`}</td>
                        <td className="font-mono">{r.business_date ? String(r.business_date).slice(0, 10) : "—"}</td>
                        <td className="font-mono font-semibold">{meta.roomNumber || "—"}</td>
                        <td className="max-w-[160px] truncate">{meta.agentName || "—"}</td>
                        <td>
                          {r.table_label || "Counter"}{" "}
                          <span className="text-[10px] text-[var(--hos-ink-3)]">({r.sale_path || "counter"})</span>
                        </td>
                        <td>{r.tenders || "—"}</td>
                        <td className="text-right tabular-nums">{r.line_count ?? "—"}</td>
                        <td className="hos-num text-right">
                          {formatNu(Number(r.sc_amount ?? 0) + Number(r.gst_amount ?? 0))}
                        </td>
                        <td className="hos-num text-right font-semibold">{formatNu(Number(r.total_amount ?? 0))}</td>
                        <td>
                          {meta.stayId ? (
                            <button
                              type="button"
                              data-testid="sales-row-open-stay"
                              className="rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-semibold text-[var(--hos-primary)]"
                              onClick={(e) => {
                                e.stopPropagation();
                                openStay(meta.stayId!);
                              }}
                            >
                              StayHub
                            </button>
                          ) : (
                            <span className="text-[var(--hos-ink-3)]">—</span>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : !agentsLoaded && !agentsError && agents.length === 0 ? (
              <p className="p-4 text-xs text-[var(--hos-ink-3)]">Loading agents…</p>
            ) : agentRows.length === 0 ? (
              <EmptyState
                title={agentsError ? "Could not load agents" : "No agents"}
                description={
                  agentsError ??
                  "Add tour operators on Agents, then return here to open StayHub and print bills."
                }
              />
            ) : (
              <div className="flex min-h-0 flex-col gap-3 p-1 lg:flex-row" data-testid="sales-agent-list">
                <div className="min-w-0 flex-1">
                  <table>
                    <thead>
                      <tr>
                        <th>Agent</th>
                        <th className="text-right">Stays</th>
                        <th className="text-right">In house</th>
                        <th className="text-right">POS bills</th>
                      </tr>
                    </thead>
                    <tbody>
                      {agentRows.map((a) => (
                        <tr
                          key={a.id}
                          className="hos-sheet-row"
                          data-clickable="true"
                          data-testid="sales-agent-row"
                          data-agent-id={a.id}
                          role="button"
                          tabIndex={0}
                          style={
                            selectedAgentId === a.id
                              ? { background: "color-mix(in srgb, var(--hos-primary) 12%, transparent)" }
                              : undefined
                          }
                          onClick={() => openAgentStayHub(a.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              openAgentStayHub(a.id);
                            }
                          }}
                        >
                          <td>
                            <div className="font-semibold text-[var(--hos-ink)]">{a.name}</div>
                            <div className="font-mono text-[11px] text-[var(--hos-ink-3)]">{a.code}</div>
                          </td>
                          <td className="text-right tabular-nums">{a.stays}</td>
                          <td className="text-right tabular-nums">{a.inHouse}</td>
                          <td className="text-right tabular-nums">{a.posBills}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {selectedAgent ? (
                  <div
                    className="flex w-full shrink-0 flex-col gap-3 lg:w-[340px]"
                    data-testid="sales-agent-panel"
                  >
                    <div>
                      <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
                        {selectedAgent.name}
                      </p>
                      <p className="m-0 mt-1 text-[11px] text-[var(--hos-ink-3)]">
                        StayHub prints Agency bill / Guest bill. Reprint POS checks below.
                      </p>
                      {selectedStays[0] ? (
                        <Button
                          size="sm"
                          className="mt-2 w-full"
                          data-testid="sales-open-stayhub"
                          onClick={() => openStay(preferredStayForHub(selectedStays)!.id)}
                        >
                          Open StayHub
                        </Button>
                      ) : null}
                    </div>
                    <div>
                      <p className="m-0 mb-1 text-[11px] font-semibold">Stays</p>
                      {selectedStays.length === 0 ? (
                        <EmptyState
                          title="No stays"
                          description="No bookings for this agent in the date range."
                        />
                      ) : (
                        selectedStays.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            data-testid="sales-agent-stay"
                            className="mb-1 w-full rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2 text-left"
                            onClick={() => openStay(s.id)}
                          >
                            <div className="text-[12px] font-semibold text-[var(--hos-ink)]">{s.guestName}</div>
                            <div className="text-[11px] text-[var(--hos-ink-3)]">
                              {s.confirmationNo} · Rm {s.roomNumber || "—"} · {s.checkIn} → {s.checkOut} ·{" "}
                              {s.status.replace("_", " ")}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                    <div>
                      <p className="m-0 mb-1 text-[11px] font-semibold">POS bills</p>
                      {selectedPos.length === 0 ? (
                        <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">No room-charged POS bills for these stays.</p>
                      ) : (
                        selectedPos.map((o) => {
                          const row = rows.find((r) => r.id === o.id);
                          return (
                            <div
                              key={o.id}
                              className="mb-1 flex items-center gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2"
                            >
                              <button
                                type="button"
                                className="min-w-0 flex-1 text-left"
                                onClick={() => openBill(o.id)}
                              >
                                <div className="font-mono text-[12px] font-semibold">
                                  {row?.invoice_no ?? `#${o.id.slice(0, 8)}`}
                                </div>
                                <div className="text-[11px] text-[var(--hos-ink-3)]">
                                  {row?.table_label || "Room"} · {row?.business_date ? String(row.business_date).slice(0, 10) : "—"} ·{" "}
                                  {formatNu(Number(row?.total_amount ?? 0))}
                                </div>
                              </button>
                              <Button
                                size="sm"
                                variant="secondary"
                                data-testid="sales-agent-pos-reprint"
                                onClick={() => {
                                  void reprintPosBill(o.id);
                                }}
                              >
                                Reprint
                              </Button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
          {open ? (
            <DeskSidebar
              open
              kicker="Sales bill"
              title={open.invoiceNo ?? open.id.slice(0, 8)}
              subtitle={`${open.tableLabel || "Counter"} · ${open.businessDate ?? ""} · ${formatNu(open.total)}`}
              onClose={() => setOpen(null)}
              testId="sales-bill-sidebar"
              footer={
                <div className="flex w-full flex-col gap-2">
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={openBusy}
                    onClick={() => {
                      void reprintPosBill(open.id);
                    }}
                  >
                    Reprint POS bill
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    data-testid="sales-bill-open-stay"
                    onClick={() => openStayForBill(open)}
                  >
                    Open StayHub
                  </Button>
                </div>
              }
            >
              <p className="m-0 mb-2 text-[11px] text-[var(--hos-ink-3)]">
                Net {formatNu(open.net)} · SC {formatNu(open.sc)} · GST {formatNu(open.gst)} · {open.status}
              </p>
              <p className="m-0 mb-2 text-[11px] font-semibold">
                {open.payments.map((p) => `${p.tender} ${formatNu(p.amount)}`).join(" + ") || "No tender rows"}
              </p>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[10px] uppercase text-[var(--hos-ink-3)]">
                    <th className="py-1">Item</th>
                    <th className="py-1 text-right">Qty</th>
                    <th className="py-1 text-right">Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {open.lines.map((l, i) => (
                    <tr key={`${l.name}-${i}`} className="border-t border-[var(--hos-line)]">
                      <td className="py-1 pr-1">{l.name}</td>
                      <td className="py-1 text-right tabular-nums">{l.qty}</td>
                      <td className="py-1 text-right font-mono">{formatNu(l.netUnit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DeskSidebar>
          ) : null}
        </div>
      </SheetGrid>
    </SheetFrame>
  );
}
