import { Drawer } from "vaul";
import { FileText, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Badge, Button, EmptyState, GlassPanel, SheetFrame, SheetGrid, SheetMoreMenu, SheetRibbon } from "@hos-v2/ui";
import {
  rateCardById,
  useCommercialStore,
  type Agent,
} from "../lib/commercial-store";
import { properAgentDirectory } from "@hos-v2/domain";
import { buildPartneredAgentRows, type PartneredAgentRow } from "../lib/b2b-portfolio";
import { stayMatchesAgent } from "../lib/intelligence/agent-intelligence";
import { DEMO_MOU_PROPERTY_ID, useMouStore } from "../lib/mou-store";
import { usePartnerPortalStore } from "../lib/partner-portal-store";
import { useExtrasStore } from "../lib/extras-store";
import { hydratePartnersRemote } from "../lib/partners-remote";
import { AgentAddModal } from "./registry/AgentAddModal";
import { formatNu, useFrontOfficeStore, type Stay } from "../lib/front-office-store";
import {
  agentHasBookings,
  agentRowsToCsv,
  filterAgentRows,
  type AgentListFilter,
  type AgentListSegment,
  type AgentListSort,
} from "../lib/agent-list";
import { escapePrintHtml, printHtmlDocument } from "../lib/print-html";
import { PaidUnpaidBar } from "./PaidUnpaidBar";
import { refreshAgentMoneyAfterReceipt } from "../lib/agent-money-refresh";
import { AgentPrintPackOverlay } from "./AgentPrintPackOverlay";
import { AgentReceiptPanel } from "./AgentReceiptPanel";

type DossierTab = "bookings" | "unpaid" | "statement" | "more";

export function AgentsPage() {
  const [params, setParams] = useSearchParams();
  const vaultAgents = useCommercialStore((s) => s.agents);
  const agentsLoaded = useCommercialStore((s) => s.agentsLoaded);
  const agentsError = useCommercialStore((s) => s.agentsError);
  const agents = useMemo(
    () => properAgentDirectory(vaultAgents),
    [vaultAgents],
  );
  const cells = useCommercialStore((s) => s.cells);
  const rateCards = useCommercialStore((s) => s.rateCards);
  const agentLinks = useCommercialStore((s) => s.agentLinks);
  const assignAgentRateCard = useCommercialStore((s) => s.assignAgentRateCard);
  const season = useCommercialStore((s) => s.season);
  const mealPlan = useCommercialStore((s) => s.mealPlan);
  const changeRequests = usePartnerPortalStore((s) => s.changeRequests);
  const deskReviewChange = usePartnerPortalStore((s) => s.deskReviewChange);
  const depositSlips = usePartnerPortalStore((s) => s.depositSlips);
  const verifyDeposit = usePartnerPortalStore((s) => s.verifyDeposit);
  const mouLinks = useMouStore((s) => s.links);
  const fiscalDocs = useExtrasStore((s) => s.fiscalDocs);
  const stays = useFrontOfficeStore((s) => s.stays);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const openStay = useFrontOfficeStore((s) => s.openStay);

  const [segment, setSegment] = useState<AgentListSegment>("with_bookings");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AgentListFilter>("all");
  const [sort, setSort] = useState<AgentListSort>("unpaid");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dossierTab, setDossierTab] = useState<DossierTab>("bookings");
  const [statementOpen, setStatementOpen] = useState(false);
  const [statementAgentId, setStatementAgentId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const bd = businessDate || new Date().toISOString().slice(0, 10);

  const depositAwaitingByAgent = useMemo(() => {
    const map: Record<string, number> = {};
    for (const d of depositSlips) {
      if (d.status !== "awaiting_desk") continue;
      map[d.agentId] = (map[d.agentId] ?? 0) + 1;
    }
    return map;
  }, [depositSlips]);

  const partneredRows = useMemo(
    () =>
      buildPartneredAgentRows({
        agents,
        links: mouLinks,
        rateCards,
        cells,
        season,
        mealPlan,
        stays,
        fiscalDocs,
        depositAwaitingByAgent,
        businessDate: bd,
        propertyId: DEMO_MOU_PROPERTY_ID,
      }),
    [
      agents,
      mouLinks,
      rateCards,
      cells,
      season,
      mealPlan,
      stays,
      fiscalDocs,
      depositAwaitingByAgent,
      bd,
    ],
  );

  useEffect(() => {
    void refreshAgentMoneyAfterReceipt();
  }, []);

  useEffect(() => {
    const f = params.get("filter");
    if (f === "unpaid" || f === "overdue" || f === "active") setFilter(f);
    const agentQ = params.get("agent");
    if (agentQ) {
      setQuery(agentQ);
      setSegment("with_bookings");
      const hit =
        partneredRows.find(
          (r) =>
            r.code.toLowerCase() === agentQ.toLowerCase() ||
            r.name.toLowerCase().includes(agentQ.toLowerCase()),
        ) ?? null;
      if (hit) {
        setSelectedId(hit.agentId);
        if (params.get("print") === "1") {
          setStatementAgentId(hit.agentId);
          setStatementOpen(true);
        } else {
          setDrawerOpen(true);
          setDossierTab("unpaid");
        }
      }
    }
    if (params.get("print") === "1" && !agentQ) {
      /* Cmd+K lands here — open print for first unpaid booker when possible */
      const first = partneredRows.find((r) => agentHasBookings(r) && r.arOutstanding > 0);
      if (first) {
        setStatementAgentId(first.agentId);
        setStatementOpen(true);
      }
    }
  }, [params, partneredRows]);

  const directory = useMemo(
    () =>
      filterAgentRows({
        rows: partneredRows,
        segment,
        query,
        filter,
        sort,
      }),
    [partneredRows, segment, query, filter, sort],
  );

  const bookedPool = useMemo(
    () => partneredRows.filter(agentHasBookings),
    [partneredRows],
  );
  const kpiUnpaid = bookedPool.reduce((n, r) => n + r.arOutstanding, 0);
  const kpiOverdue = bookedPool.reduce((n, r) => n + r.aging90, 0);
  const followUps = useMemo(
    () =>
      bookedPool
        .filter((r) => r.arOutstanding > 0.5 || r.aging90 > 0.5)
        .sort((a, b) => b.arOutstanding - a.arOutstanding)
        .slice(0, 8),
    [bookedPool],
  );

  const selectedAgent =
    agents.find((a) => a.id === selectedId) ??
    agents.find((a) => a.id === directory[0]?.agentId) ??
    null;
  const selectedRow =
    partneredRows.find((r) => r.agentId === selectedAgent?.id) ?? null;

  const agentStays = useMemo(() => {
    if (!selectedAgent) return [];
    return stays
      .filter((s) => stayMatchesAgent(s, selectedAgent))
      .filter((s) => {
        if (!fromDate && !toDate) return true;
        const from = fromDate || "0000-01-01";
        const to = toDate || "9999-12-31";
        return s.checkIn <= to && s.checkOut >= from;
      })
      .sort((a, b) => b.checkIn.localeCompare(a.checkIn));
  }, [stays, selectedAgent, fromDate, toDate]);

  const statementAgent =
    agents.find((a) => a.id === statementAgentId) ?? selectedAgent;

  const openDossier = (agentId: string, tab: DossierTab = "bookings") => {
    setSelectedId(agentId);
    setDossierTab(tab);
    setDrawerOpen(true);
  };

  const openStatement = (agentId: string) => {
    setSelectedId(agentId);
    setStatementAgentId(agentId);
    setStatementOpen(true);
  };

  const clearFilters = () => {
    setQuery("");
    setFilter("all");
    setSort("unpaid");
    setFromDate("");
    setToDate("");
    setParams({}, { replace: true });
  };

  const exportCsv = () => {
    if (directory.length === 0) {
      toast.error("Nothing to export");
      return;
    }
    const csv = agentRowsToCsv(directory);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `agents-${segment}-${bd}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${directory.length} agents`);
  };

  const printList = () => {
    if (directory.length === 0) {
      toast.error("Nothing to print");
      return;
    }
    try {
      const rows = directory
        .map(
          (r) => `<tr>
          <td>${escapePrintHtml(r.name)}</td>
          <td>${escapePrintHtml(r.code)}</td>
          <td style="text-align:right">${r.arOutstanding.toFixed(2)}</td>
          <td style="text-align:right">${r.paidTotal.toFixed(2)}</td>
          <td style="text-align:right">${r.staysInHouse}</td>
          <td style="text-align:right">${r.staysArriving}</td>
          <td style="text-align:right">${r.staysHeld}</td>
          <td style="text-align:right">${r.aging90.toFixed(2)}</td>
        </tr>`,
        )
        .join("");
      printHtmlDocument(
        `<!doctype html><html><head><title>Agents</title>
<style>
  body{font-family:Georgia,serif;padding:24px;color:#111}
  h1{font-size:20px;margin:0 0 6px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{border:1px solid #ccc;padding:6px 8px}
  th{background:#f4f4f4;text-align:left}
</style></head><body>
<h1>Agents · ${escapePrintHtml(segment === "with_bookings" ? "With bookings" : "Directory")}</h1>
<p>${directory.length} agents · Unpaid Nu ${kpiUnpaid.toFixed(2)}</p>
<table>
<thead><tr><th>Agent</th><th>Code</th><th>Unpaid</th><th>Paid</th><th>IH</th><th>Arr</th><th>Held</th><th>Overdue</th></tr></thead>
<tbody>${rows}</tbody>
</table></body></html>`,
        "Agents",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Print failed");
    }
  };

  const chip = (active: boolean) =>
    `rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors ${
      active
        ? "border-[color-mix(in_srgb,var(--hos-primary)_40%,transparent)] bg-[color-mix(in_srgb,var(--hos-primary)_10%,transparent)] text-[var(--hos-primary)]"
        : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)] hover:text-[var(--hos-ink)]"
    }`;

  const filtersActive = query.trim() !== "" || filter !== "all" || sort !== "unpaid";
  const directoryCount = partneredRows.length - bookedPool.length;
  const viewUnpaid = directory.reduce((n, r) => n + r.arOutstanding, 0);

  const renderRow = (row: PartneredAgentRow) => {
    const booked = agentHasBookings(row);
    return (
      <tr
        key={row.agentId}
        className="cursor-pointer transition-colors hover:bg-[color-mix(in_srgb,var(--hos-primary)_4%,transparent)]"
        onClick={() => openDossier(row.agentId)}
      >
        <td className="px-4 py-3">
          <button
            type="button"
            data-testid="agent-open-dossier"
            className="flex flex-col gap-0.5 text-left"
            onClick={(e) => {
              e.stopPropagation();
              openDossier(row.agentId);
            }}
          >
            <span className="text-[13px] font-medium text-[var(--hos-ink)]">{row.name}</span>
            <span className="flex items-center gap-2 font-mono text-[11px] text-[var(--hos-ink-3)]">
              {row.code}
              {row.creditHold ? <Badge tone="danger">Credit hold</Badge> : null}
              {!booked ? <span className="font-sans">No bookings yet</span> : null}
            </span>
          </button>
        </td>
        <td
          className={`px-4 py-3 text-right font-mono text-[13px] font-medium tabular-nums ${
            row.arOutstanding > 0.5 ? "text-[var(--hos-ruby)]" : "text-[var(--hos-ink-3)]"
          }`}
        >
          {formatNu(row.arOutstanding)}
        </td>
        <td className="px-4 py-3 text-right font-mono text-[13px] tabular-nums text-[var(--hos-ink-2)]">
          {formatNu(row.paidTotal)}
        </td>
        <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--hos-ink-2)]">
          {row.staysInHouse || "—"}
        </td>
        <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--hos-ink-2)]">
          {row.staysArriving || "—"}
        </td>
        <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--hos-ink-2)]">
          {row.staysHeld || "—"}
        </td>
        <td
          className={`px-4 py-3 text-right font-mono tabular-nums ${
            row.aging90 > 0.5 ? "text-[var(--hos-brass)]" : "text-[var(--hos-ink-3)]"
          }`}
        >
          {row.aging90 > 0.5 ? formatNu(row.aging90) : "—"}
        </td>
        <td className="px-4 py-3 text-right">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Print statement for ${row.name}`}
            onClick={(e) => {
              e.stopPropagation();
              openStatement(row.agentId);
            }}
          >
            <FileText className="size-4" aria-hidden />
            Statement
          </Button>
        </td>
      </tr>
    );
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="Agents"
        tabs={[
          { id: "with_bookings", label: "With bookings", count: bookedPool.length },
          { id: "directory", label: "Directory", count: directoryCount },
        ]}
        tab={segment}
        onTab={(id) => setSegment(id as typeof segment)}
        chips={
          <>
            <button
              type="button"
              className="hos-sheet-chip"
              onClick={() => {
                setSegment("with_bookings");
                setFilter("unpaid");
              }}
            >
              Unpaid {formatNu(kpiUnpaid)}
            </button>
            <button
              type="button"
              className="hos-sheet-chip"
              onClick={() => {
                setSegment("with_bookings");
                setFilter("overdue");
              }}
            >
              Overdue {formatNu(kpiOverdue)}
            </button>
          </>
        }
        find={
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.currentTarget.blur();
              }
            }}
            placeholder="Search agent or code"
            aria-label="Search agents"
            className="min-w-[180px] flex-1"
          />
        }
        more={
          <SheetMoreMenu
            items={[
              { id: "csv", label: "Export CSV", onSelect: exportCsv },
              { id: "print", label: "Print list", onSelect: printList },
            ]}
          />
        }
        primary={
          <Button size="sm" onClick={() => setAddOpen(true)} data-testid="agents-add-open">
            <UserPlus className="size-4" aria-hidden />
            Add agent
          </Button>
        }
      />
      <SheetGrid>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-2">
        <GlassPanel className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[12px] text-[var(--hos-ink-3)]">
              Show
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as AgentListFilter)}
                className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-[12px] font-medium text-[var(--hos-ink)]"
              >
                <option value="all">All</option>
                <option value="unpaid">Unpaid</option>
                <option value="overdue">Overdue</option>
                <option value="active">Active</option>
                <option value="in_house">In-house</option>
                <option value="arriving">Arriving</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-[12px] text-[var(--hos-ink-3)]">
              Sort
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as AgentListSort)}
                className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-[12px] font-medium text-[var(--hos-ink)]"
              >
                <option value="unpaid">Unpaid</option>
                <option value="name">Name</option>
                <option value="paid">Paid</option>
                <option value="in_house">In-house</option>
                <option value="arriving">Arriving</option>
                <option value="code">Code</option>
              </select>
            </label>
            {filtersActive ? (
              <Button size="sm" variant="ghost" onClick={clearFilters}>
                Clear
              </Button>
            ) : null}
          </div>

          <p className="m-0 font-mono text-[12px] tabular-nums text-[var(--hos-ink-3)]">
            {directory.length} agent{directory.length === 1 ? "" : "s"}
            {viewUnpaid > 0.5 ? ` · ${formatNu(viewUnpaid)} unpaid` : ""}
          </p>

          {agents.length === 0 && agentsError ? (
            <EmptyState
              title="Could not load agents"
              description={`${agentsError} — your agents are safe; retry to reload the list.`}
              action={
                <Button size="sm" variant="secondary" onClick={() => void hydratePartnersRemote()}>
                  Retry
                </Button>
              }
            />
          ) : agents.length === 0 && !agentsLoaded ? (
            <div className="grid gap-2" aria-busy="true" aria-label="Loading agents">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-2xl bg-[var(--hos-canvas-2)]" />
              ))}
            </div>
          ) : agents.length === 0 ? (
            <EmptyState
              title="No travel agents at this hotel yet"
              description="Pick agents from the Innora agent library (900+ Bhutan, Jaigaon and India agencies), or add a new one."
              action={
                <Button size="sm" onClick={() => setAddOpen(true)}>
                  Add agent
                </Button>
              }
            />
          ) : directory.length === 0 ? (
            <EmptyState
              title={
                segment === "with_bookings"
                  ? "No agent bookings yet"
                  : "Directory is empty"
              }
              description={
                segment === "with_bookings"
                  ? "Open Directory for partners without stays, or create a reservation."
                  : "Every partner currently has bookings — switch to With bookings."
              }
              action={
                <div className="flex flex-wrap gap-2">
                  {segment === "with_bookings" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setSegment("directory")}
                    >
                      Open Directory
                    </Button>
                  ) : null}
                  <Button size="sm" variant="secondary" asChild>
                    <Link to="/reservations">Reservations</Link>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              <ul className="m-0 grid list-none gap-2 p-0 md:hidden">
                {directory.map((row) => (
                  <li key={row.agentId}>
                    <div className="hos-cell flex flex-col gap-3 rounded-xl border border-[var(--hos-line)] p-4">
                      <button
                        type="button"
                        data-testid="agent-open-dossier"
                        className="flex flex-col gap-2 text-left"
                        onClick={() => openDossier(row.agentId)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[14px] font-medium text-[var(--hos-ink)]">
                            {row.name}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--hos-ink-3)]">
                            {row.code}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between">
                          <span className="text-[12px] text-[var(--hos-ink-3)]">Unpaid</span>
                          <span
                            className={`font-mono text-[15px] font-medium tabular-nums ${
                              row.arOutstanding > 0.5
                                ? "text-[var(--hos-ruby)]"
                                : "text-[var(--hos-ink-3)]"
                            }`}
                          >
                            {formatNu(row.arOutstanding)}
                          </span>
                        </div>
                        <div className="text-[12px] text-[var(--hos-ink-3)]">
                          In-house {row.staysInHouse} · Arriving {row.staysArriving} · Held{" "}
                          {row.staysHeld}
                          {row.creditHold ? " · Credit hold" : ""}
                        </div>
                      </button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openStatement(row.agentId)}
                      >
                        <FileText className="size-4" aria-hidden />
                        Statement
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] md:block">
                <table
                  className="w-full min-w-[820px] text-left text-[12px]"
                  data-testid="agents-partnered-directory"
                >
                  <thead className="sticky top-0 z-[1] bg-[var(--hos-cell)]">
                    <tr className="border-b border-[var(--hos-line)] text-[12px] font-medium text-[var(--hos-ink-3)]">
                      <th className="px-4 py-2.5 font-medium">Agent</th>
                      <th className="px-4 py-2.5 text-right font-medium">Unpaid</th>
                      <th className="px-4 py-2.5 text-right font-medium">Paid</th>
                      <th className="px-4 py-2.5 text-right font-medium">In-house</th>
                      <th className="px-4 py-2.5 text-right font-medium">Arriving</th>
                      <th className="px-4 py-2.5 text-right font-medium">Held</th>
                      <th className="px-4 py-2.5 text-right font-medium">90+ days</th>
                      <th className="px-4 py-2.5">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hos-line)]">
                    {directory.map(renderRow)}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </GlassPanel>
        </div>
      </SheetGrid>

      <Drawer.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Drawer.Content className="fixed bottom-0 right-0 z-50 flex h-[92vh] w-full max-w-lg flex-col rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-surface)] shadow-2xl outline-none md:rounded-l-2xl md:rounded-tr-none">
            <div className="border-b border-[var(--hos-line)] px-5 py-4">
              <Drawer.Title className="m-0 text-[16px] font-medium text-[var(--hos-ink)]">
                {selectedAgent?.name ?? "Agent"}
              </Drawer.Title>
              <p className="m-0 mt-1 font-mono text-[11px] text-[var(--hos-ink-3)]">
                {selectedAgent?.code} · {selectedRow?.rateCardCode ?? "No rate card"}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {(
                  [
                    ["bookings", "Bookings"],
                    ["unpaid", "Unpaid"],
                    ["statement", "Statement"],
                    ["more", "More"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={chip(dossierTab === id)}
                    onClick={() => setDossierTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {!selectedAgent || !selectedRow ? (
                <p className="text-sm text-[var(--hos-ink-3)]">Select an agent.</p>
              ) : dossierTab === "bookings" ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1 text-[12px] text-[var(--hos-ink-3)]">
                      From
                      <input
                        type="date"
                        value={fromDate}
                        onChange={(e) => setFromDate(e.target.value)}
                        className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-[12px] text-[var(--hos-ink)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[12px] text-[var(--hos-ink-3)]">
                      To
                      <input
                        type="date"
                        value={toDate}
                        onChange={(e) => setToDate(e.target.value)}
                        className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-[12px] text-[var(--hos-ink)]"
                      />
                    </label>
                    {fromDate || toDate ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setFromDate("");
                          setToDate("");
                        }}
                      >
                        All dates
                      </Button>
                    ) : null}
                  </div>
                  {agentStays.length === 0 ? (
                    <EmptyState
                      title="No stays"
                      description="No bookings match this agent in the date range."
                    />
                  ) : (
                    agentStays.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="hos-cell rounded-xl border border-[var(--hos-line)] p-3 text-left"
                        onClick={() => openStay(s.id)}
                      >
                        <div className="font-semibold text-[var(--hos-ink)]">
                          {s.guestName}
                        </div>
                        <div className="text-[11px] text-[var(--hos-ink-3)]">
                          {s.confirmationNo} · {s.checkIn} → {s.checkOut} ·{" "}
                          {s.status.replace("_", " ")}
                        </div>
                      </button>
                    ))
                  )}
                  <Button size="sm" variant="secondary" asChild>
                    <Link to="/reservations">Open Reservations</Link>
                  </Button>
                </div>
              ) : dossierTab === "unpaid" ? (
                <div className="flex flex-col gap-3">
                  <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4">
                    <div className="text-[12px] text-[var(--hos-ink-3)]">Unpaid</div>
                    <div className="mt-1 font-mono text-[24px] font-medium tabular-nums text-[var(--hos-ruby)]">
                      {formatNu(selectedRow.arOutstanding)}
                    </div>
                    <div className="mt-2 text-[12px] text-[var(--hos-ink-2)]">
                      Paid {formatNu(selectedRow.paidTotal)} · Credit limit{" "}
                      {formatNu(selectedRow.creditLimit)}
                    </div>
                    <PaidUnpaidBar
                      paid={selectedRow.paidTotal}
                      unpaid={selectedRow.arOutstanding}
                      className="mt-3"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <div className="rounded-lg border border-[var(--hos-line)] p-2">
                      Current / aging
                      <div className="font-mono font-semibold">
                        {formatNu(selectedAgent.aging.current)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--hos-line)] p-2">
                      30 days
                      <div className="font-mono font-semibold">
                        {formatNu(selectedAgent.aging.d30)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--hos-line)] p-2">
                      60 days
                      <div className="font-mono font-semibold">
                        {formatNu(selectedAgent.aging.d60)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--hos-line)] p-2">
                      90+ days
                      <div className="font-mono font-semibold text-[var(--hos-ruby)]">
                        {formatNu(selectedAgent.aging.d90)}
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => openStatement(selectedAgent.id)}
                  >
                    Print statement
                  </Button>
                </div>
              ) : dossierTab === "statement" ? (
                <div className="flex flex-col gap-3">
                  <p className="m-0 text-[13px] text-[var(--hos-ink-2)]">
                    The print pack builds the agent statement, either unpaid only or the
                    full archive.
                  </p>
                  <Button size="sm" onClick={() => openStatement(selectedAgent.id)}>
                    Open print pack
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const csv = agentRowsToCsv([selectedRow]);
                      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `${selectedAgent.code}-summary.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                      toast.success("Exported agent summary");
                    }}
                  >
                    Export agent CSV
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 text-[13px]">
                  <div className="rounded-xl border border-[var(--hos-line)] p-3">
                    <div className="text-[12px] text-[var(--hos-ink-3)]">MoU and rate</div>
                    <div className="mt-1 font-semibold text-[var(--hos-ink)]">
                      {selectedRow.mouStatus} · {selectedRow.rateCardCode}
                    </div>
                    <div className="text-[12px] text-[var(--hos-ink-3)]">
                      Dbl net{" "}
                      {selectedRow.doubleNet != null
                        ? formatNu(selectedRow.doubleNet)
                        : "—"}
                    </div>
                    <Button size="sm" variant="ghost" className="mt-2" asChild>
                      <Link to="/rates">Open Rates</Link>
                    </Button>
                  </div>
                  <AgentReceiptPanel agentId={selectedAgent.id} agentCode={selectedAgent.code} />
                  <div className="rounded-xl border border-[var(--hos-line)] p-3">
                    <div className="text-[12px] text-[var(--hos-ink-3)]">
                      Partner change requests
                    </div>
                    {changeRequests.filter(
                      (c) => c.agentId === selectedAgent.id && c.status === "pending",
                    ).length === 0 ? (
                      <p className="m-0 mt-1 text-[12px] text-[var(--hos-ink-3)]">None</p>
                    ) : (
                      changeRequests
                        .filter(
                          (c) =>
                            c.agentId === selectedAgent.id && c.status === "pending",
                        )
                        .map((c) => (
                          <div
                            key={c.id}
                            className="mt-2 flex items-center justify-between gap-2"
                          >
                            <span className="text-[12px]">{c.summary ?? c.kind}</span>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                void deskReviewChange(c.id, "approved").then((res) => {
                                  if (!res.ok) toast.error(res.error);
                                  else toast.success("Change approved");
                                });
                              }}
                            >
                              Approve
                            </Button>
                          </div>
                        ))
                    )}
                  </div>
                  <div className="rounded-xl border border-[var(--hos-line)] p-3">
                    <div className="text-[12px] text-[var(--hos-ink-3)]">Deposit proofs</div>
                    {depositSlips.filter(
                      (d) =>
                        d.agentId === selectedAgent.id && d.status === "awaiting_desk",
                    ).length === 0 ? (
                      <p className="m-0 mt-1 text-[12px] text-[var(--hos-ink-3)]">None</p>
                    ) : (
                      depositSlips
                        .filter(
                          (d) =>
                            d.agentId === selectedAgent.id &&
                            d.status === "awaiting_desk",
                        )
                        .map((d) => (
                          <div
                            key={d.id}
                            className="mt-2 flex items-center justify-between gap-2"
                          >
                            <span className="text-[12px]">
                              {formatNu(d.amount)} · {d.ref ?? "slip"}
                            </span>
                            <Button
                              size="sm"
                              onClick={() => {
                                void verifyDeposit(d.id, "verified", selectedAgent.id).then(
                                  (res) => {
                                    if (!res.ok) toast.error(res.error);
                                    else toast.success("Deposit verified");
                                  },
                                );
                              }}
                            >
                              Verify
                            </Button>
                          </div>
                        ))
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="ghost" asChild>
                      <Link to="/partner">Partner portal</Link>
                    </Button>
                    <Button size="sm" variant="ghost" asChild>
                      <Link to="/finance">Finance hub</Link>
                    </Button>
                    <Button size="sm" variant="ghost" asChild>
                      <Link to={`/reports?intel=agents`}>Insights</Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-2 text-[11px] text-[var(--hos-ink-3)]">
                    <span>Rate cards</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedAgent.rateCardIds ?? []).length === 0 ? (
                        <span className="text-[12px] text-[var(--hos-ink-2)]">PUBLIC · unlinked</span>
                      ) : (
                        (selectedAgent.rateCardIds ?? []).map((cardId) => {
                          const card = rateCardById(rateCards, cardId);
                          return (
                            <span
                              key={cardId}
                              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 text-[12px] text-[var(--hos-ink)] sm:min-h-8"
                            >
                              {card?.code ?? "card"}
                              <button
                                type="button"
                                className="min-h-8 px-1 text-[var(--hos-ink-3)]"
                                aria-label={`Unlink ${card?.code ?? "card"}`}
                                data-testid="agent-rate-card-unlink"
                                onClick={() => {
                                  void assignAgentRateCard(selectedAgent.id, cardId, { unlink: true }).then((res) => {
                                    if (!res.ok) toast.error("Rate card not removed", { description: res.error });
                                    else toast.success(`${selectedAgent.name} · removed ${card?.code ?? "card"}`);
                                  });
                                }}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })
                      )}
                    </div>
                    <select
                      className="hos-input min-h-11 rounded-xl px-3 py-2 text-sm text-[var(--hos-ink)]"
                      data-testid="agent-rate-card-change"
                      value=""
                      onChange={(e) => {
                        const next = e.target.value;
                        if (!next) return;
                        void assignAgentRateCard(selectedAgent.id, next).then((res) => {
                          if (!res.ok) toast.error("Rate card not added", { description: res.error });
                          else {
                            const code = rateCardById(rateCards, next)?.code ?? "card";
                            toast.success(`${selectedAgent.name} · ${code}`);
                          }
                        });
                      }}
                    >
                      <option value="">Add a rate card…</option>
                      {rateCards
                        .filter((c) => c.active && !(selectedAgent.rateCardIds ?? []).includes(c.id))
                        .map((c) => {
                          const takenBy =
                            c.kind === "mou"
                              ? Object.entries(agentLinks).find(
                                  ([id, cardIds]) => cardIds.includes(c.id) && id !== selectedAgent.id,
                                )?.[0]
                              : undefined;
                          const takenName = takenBy
                            ? vaultAgents.find((a) => a.id === takenBy)?.name
                            : null;
                          return (
                            <option key={c.id} value={c.id} disabled={Boolean(takenBy)}>
                              {c.code} · {c.name}
                              {takenName ? ` · ${takenName}` : ""}
                            </option>
                          );
                        })}
                    </select>
                  </div>
                </div>
              )}
            </div>
            <div className="border-t border-[var(--hos-line)] p-3">
              <Button
                className="w-full"
                variant="secondary"
                onClick={() => selectedAgent && openStatement(selectedAgent.id)}
                disabled={!selectedAgent}
              >
                Print statement
              </Button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      <AgentPrintPackOverlay
        open={statementOpen}
        agent={statementAgent}
        stays={stays}
        fiscalDocs={fiscalDocs}
        onClose={() => {
          setStatementOpen(false);
          setStatementAgentId(null);
        }}
      />
      {addOpen ? <AgentAddModal onClose={() => setAddOpen(false)} /> : null}
    </SheetFrame>
  );
}
