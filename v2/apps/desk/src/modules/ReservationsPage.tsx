import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import { ChevronDown, Download, SlidersHorizontal, Users, X } from "lucide-react";
import {
  Badge,
  Button,
  EmptyState,
  GlassPanel,
  ModuleFrame,
  MorphTabs,
} from "@hos-v2/ui";
import {
  formatNu,
  folioBalance,
  folioTotals,
  stayQuotedTotal,
  stayShowsQuote,
  useFrontOfficeStore,
  type BookingStatus,
  type Stay,
} from "../lib/front-office-store";
import { runCommand } from "../lib/api";
import { buildPartneredAgentRows } from "../lib/b2b-portfolio";
import { useCommercialStore } from "../lib/commercial-store";
import { DEMO_MOU_PROPERTY_ID, useMouStore } from "../lib/mou-store";
import { useExtrasStore } from "../lib/extras-store";
import { usePartnerPortalStore } from "../lib/partner-portal-store";
import { escapePrintHtml, printHtmlDocument } from "../lib/print-html";
import {
  agencyOptions,
  countFollowUp,
  filterReservations,
  groupReservationEntries,
  isCheckoutUnpaid,
  isUnassignedLive,
  reservationsToCsv,
  sumUnpaidNow,
  type ResListEntry,
  type ResMoneyChip,
  type ResSortKey,
  type ResStatusTab,
} from "../lib/reservations-list";
import { PaidUnpaidBar } from "./PaidUnpaidBar";

const FILTERS: { id: ResStatusTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "confirmed", label: "Confirmed" },
  { id: "held", label: "Held" },
  { id: "checked_in", label: "In-house" },
  { id: "checked_out", label: "Checked-out" },
  { id: "cancelled", label: "Cancelled" },
];

const SOURCE_LABEL: Record<string, string> = {
  direct: "Direct",
  walk_in: "Walk-in",
  agent: "Agent",
  ota: "OTA",
};

const MONEY_LABEL: Record<Exclude<ResMoneyChip, "none">, string> = {
  balance_due: "Balance due",
  follow_up: "Checkout unpaid",
  agent_only: "Agent bookings",
  unassigned: "Unassigned",
};

const SORT_LABEL: Record<ResSortKey, string> = {
  arrival: "Arrival",
  departure: "Departure",
  guest: "Guest",
  balance: "Balance",
  conf: "Conf #",
};

function shortDay(iso: string): string {
  if (!iso) return "any";
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

type AttentionItem = {
  id: string;
  label: string;
  value: ReactNode;
  tone: "ruby" | "brass" | "ink";
  active?: boolean;
  onClick?: () => void;
  to?: string;
  title?: string;
};

const FLAG: Record<string, string> = {
  French: "🇫🇷",
  German: "🇩🇪",
  Swiss: "🇨🇭",
  Singaporean: "🇸🇬",
  Bhutanese: "🇧🇹",
  Indian: "🇮🇳",
  Italian: "🇮🇹",
  American: "🇺🇸",
  British: "🇬🇧",
  Japanese: "🇯🇵",
};

function statusTone(
  status: BookingStatus,
  unpaid: boolean,
): "success" | "vip" | "danger" | "default" | "muted" | "teal" {
  if (unpaid) return "danger";
  if (status === "checked_in") return "success";
  if (status === "held") return "vip";
  if (status === "cancelled" || status === "no_show") return "danger";
  if (status === "confirmed") return "default";
  if (status === "checked_out") return "muted";
  return "teal";
}

function initials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(base: string, days: number): string {
  const d = new Date(`${base}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Pre-arrival value — folio only fills at check-in. Nu 0 means no rate was set. */
function QuotedNu({ amount }: { amount: number }) {
  if (amount <= 0) {
    return <span className="text-[var(--hos-ruby)]">No rate set</span>;
  }
  return (
    <span className="text-[var(--hos-ink)]" title="Booked value · posts to folio at check-in">
      {formatNu(amount)}
      <span className="ml-1 text-[10px] font-medium text-[var(--hos-ink-3)]">quoted</span>
    </span>
  );
}

export function ReservationsPage() {
  const navigate = useNavigate();
  const stays = useFrontOfficeStore((s) => s.stays);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const openStay = useFrontOfficeStore((s) => s.openStay);
  const openFastBook = useFrontOfficeStore((s) => s.openFastBook);
  const checkIn = useFrontOfficeStore((s) => s.checkIn);
  const checkOut = useFrontOfficeStore((s) => s.checkOut);
  const agents = useCommercialStore((s) => s.agents);
  const cells = useCommercialStore((s) => s.cells);
  const rateCards = useCommercialStore((s) => s.rateCards);
  const season = useCommercialStore((s) => s.season);
  const mealPlan = useCommercialStore((s) => s.mealPlan);
  const mouLinks = useMouStore((s) => s.links);
  const fiscalDocs = useExtrasStore((s) => s.fiscalDocs);
  const changeRequests = usePartnerPortalStore((s) => s.changeRequests);
  const [params, setParams] = useSearchParams();

  const [filter, setFilter] = useState<ResStatusTab>("all");
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [agentFilter, setAgentFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [moneyChip, setMoneyChip] = useState<ResMoneyChip>("none");
  const [sort, setSort] = useState<ResSortKey>("arrival");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const bd = businessDate || todayIso();

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExportOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [exportOpen]);

  useEffect(() => {
    if (params.get("fastBook") === "1") {
      openFastBook();
      params.delete("fastBook");
      setParams(params, { replace: true });
    }
    const chip = params.get("money");
    if (
      chip === "follow_up" ||
      chip === "balance_due" ||
      chip === "agent_only" ||
      chip === "unassigned"
    ) {
      setMoneyChip(chip);
    }
  }, [params, setParams, openFastBook]);

  const balances = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of stays) map[s.id] = folioBalance(s);
    return map;
  }, [stays]);

  const paidById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of stays) map[s.id] = folioTotals(s).paid;
    return map;
  }, [stays]);

  const agencies = useMemo(() => agencyOptions(stays), [stays]);

  const filtered = useMemo(
    () =>
      filterReservations({
        stays,
        balances,
        status: filter,
        source: sourceFilter,
        agent: agentFilter,
        query,
        fromDate,
        toDate,
        moneyChip,
        sort,
      }) as Stay[],
    [
      stays,
      balances,
      filter,
      sourceFilter,
      agentFilter,
      query,
      fromDate,
      toDate,
      moneyChip,
      sort,
    ],
  );

  const entries = useMemo(() => groupReservationEntries(filtered), [filtered]);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const reduceMotion = useReducedMotion() ?? false;

  const unpaidNow = useMemo(() => sumUnpaidNow(stays, balances), [stays, balances]);
  const followUpCount = useMemo(
    () => countFollowUp(stays, balances),
    [stays, balances],
  );
  const held = stays.filter((s) => s.status === "held").length;
  const unassignedCount = stays.filter((s) => isUnassignedLive(s)).length;
  const viewUnpaid = filtered.reduce(
    (n, s) => n + Math.max(0, balances[s.id] ?? 0),
    0,
  );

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
        depositAwaitingByAgent: {},
        businessDate: bd,
        propertyId: DEMO_MOU_PROPERTY_ID,
      }),
    [agents, mouLinks, rateCards, cells, season, mealPlan, stays, fiscalDocs, bd],
  );

  const agentDuesRows = useMemo(
    () =>
      partneredRows
        .filter((r) => r.arOutstanding > 0.5)
        .sort((a, b) => b.arOutstanding - a.arOutstanding),
    [partneredRows],
  );
  const agentDuesTotal = agentDuesRows.reduce((n, r) => n + r.arOutstanding, 0);
  const pendingChanges = changeRequests.filter((c) => c.status === "pending").length;

  const clearFilters = () => {
    setFilter("all");
    setQuery("");
    setSourceFilter("all");
    setAgentFilter("all");
    setFromDate("");
    setToDate("");
    setMoneyChip("none");
    setSort("arrival");
  };

  const setDatePreset = (preset: "today" | "tomorrow" | "week") => {
    if (preset === "today") {
      setFromDate(bd);
      setToDate(bd);
      return;
    }
    if (preset === "tomorrow") {
      const t = addDaysIso(bd, 1);
      setFromDate(t);
      setToDate(t);
      return;
    }
    setFromDate(bd);
    setToDate(addDaysIso(bd, 6));
  };

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.error("Nothing to export");
      return;
    }
    const csv = reservationsToCsv(filtered, balances, paidById);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reservations-${bd}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filtered.length} reservations`);
  };

  const printList = () => {
    if (filtered.length === 0) {
      toast.error("Nothing to print");
      return;
    }
    try {
      const rows = filtered
        .map((s) => {
          const bal = balances[s.id] ?? 0;
          const paid = paidById[s.id] ?? 0;
          return `<tr>
            <td>${escapePrintHtml(s.confirmationNo)}</td>
            <td>${escapePrintHtml(s.guestName)}</td>
            <td>${escapePrintHtml(s.status)}</td>
            <td>${escapePrintHtml(s.checkIn)} → ${escapePrintHtml(s.checkOut)}</td>
            <td>${escapePrintHtml(s.roomNumber ?? "—")}</td>
            <td>${escapePrintHtml(s.agencyName ?? s.source)}</td>
            <td style="text-align:right">${paid.toFixed(2)}</td>
            <td style="text-align:right">${bal.toFixed(2)}</td>
          </tr>`;
        })
        .join("");
      printHtmlDocument(
        `<!doctype html><html><head><title>Reservations</title>
<style>
  body{font-family:Georgia,serif;padding:24px;color:#111}
  h1{font-size:20px;margin:0 0 6px}
  .meta{color:#555;font-size:13px;margin-bottom:14px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{border:1px solid #ccc;padding:6px 8px}
  th{background:#f4f4f4;text-align:left}
</style></head><body>
<h1>Reservations</h1>
<div class="meta">${escapePrintHtml(bd)} · ${filtered.length} row(s) · Unpaid in view Nu ${viewUnpaid.toFixed(2)}</div>
<table>
  <thead><tr><th>Conf</th><th>Guest</th><th>Status</th><th>Stay</th><th>Room</th><th>Agent</th><th>Paid</th><th>Balance</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
</body></html>`,
        "Reservations",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Print failed");
    }
  };

  const exportManifest = async () => {
    const asOfDate = bd;
    let rows: string[][] = [];
    let source: "postgres" | "local_demo" = "local_demo";
    try {
      const api = await runCommand<{
        rows: Array<{
          confirmationNo: string;
          guestName: string;
          passportOrCid: string | null;
          nationality: string | null;
          checkIn: string;
          checkOut: string;
          roomNumber: string | null;
          guideLicense: string | null;
          vehiclePlate: string | null;
          status: string;
        }>;
      }>("compliance.immigrationManifest", { asOfDate });
      if (api.ok) {
        source = "postgres";
        rows = api.data.rows.map((r) => [
          r.confirmationNo,
          r.guestName,
          r.passportOrCid ?? "",
          r.nationality ?? "",
          r.checkIn,
          r.checkOut,
          r.roomNumber ?? "unassigned",
          r.status,
          r.guideLicense ?? "",
          r.vehiclePlate ?? "",
        ]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[Reservations] immigration API", { err: msg });
    }
    if (rows.length === 0) {
      rows = filtered.map((s) => [
        s.confirmationNo,
        s.guestName,
        s.passportOrCid,
        s.nationality,
        s.checkIn,
        s.checkOut,
        s.roomNumber ?? "unassigned",
        s.status,
        s.mealPlan,
        "",
      ]);
    }
    const csv = [
      "Ref,Guest,Passport/CID,Nationality,CheckIn,CheckOut,Room,Status,GuideLicense,VehiclePlate",
      ...rows.map((r) => r.join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tourist-manifest-${asOfDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Tourist manifest exported", {
      description: `${rows.length} rows · ${source === "postgres" ? "API" : "local"} · Immigration / RBP`,
    });
  };

  const panelFilterCount =
    (sourceFilter !== "all" ? 1 : 0) +
    (agentFilter !== "all" ? 1 : 0) +
    (fromDate || toDate ? 1 : 0) +
    (sort !== "arrival" ? 1 : 0);

  const activeFilters: { id: string; label: string; clear: () => void }[] = [];
  if (moneyChip !== "none") {
    activeFilters.push({
      id: "money",
      label: MONEY_LABEL[moneyChip],
      clear: () => setMoneyChip("none"),
    });
  }
  if (sourceFilter !== "all") {
    activeFilters.push({
      id: "source",
      label: `Source: ${SOURCE_LABEL[sourceFilter] ?? sourceFilter}`,
      clear: () => setSourceFilter("all"),
    });
  }
  if (agentFilter !== "all") {
    activeFilters.push({
      id: "agent",
      label: agentFilter,
      clear: () => setAgentFilter("all"),
    });
  }
  if (fromDate || toDate) {
    activeFilters.push({
      id: "dates",
      label:
        fromDate && fromDate === toDate
          ? shortDay(fromDate)
          : `${shortDay(fromDate)} – ${shortDay(toDate)}`,
      clear: () => {
        setFromDate("");
        setToDate("");
      },
    });
  }
  if (sort !== "arrival") {
    activeFilters.push({
      id: "sort",
      label: `Sorted by ${SORT_LABEL[sort].toLowerCase()}`,
      clear: () => setSort("arrival"),
    });
  }

  const topAgentsTitle = agentDuesRows
    .slice(0, 3)
    .map((r) => `${r.name}: ${formatNu(r.arOutstanding)}`)
    .join("\n");

  const attention: AttentionItem[] = [
    {
      id: "unpaid",
      label: "Unpaid now",
      value: formatNu(unpaidNow),
      tone: unpaidNow > 0.5 ? "ruby" : "ink",
      active: moneyChip === "balance_due",
      title: "In-house and arriving guests with a balance",
      onClick: () => setMoneyChip(moneyChip === "balance_due" ? "none" : "balance_due"),
    },
    {
      id: "follow",
      label: "Checkout unpaid",
      value: followUpCount,
      tone: followUpCount > 0 ? "ruby" : "ink",
      active: moneyChip === "follow_up",
      title: "Checked out with money still owed",
      onClick: () => {
        if (moneyChip === "follow_up") {
          setMoneyChip("none");
          return;
        }
        setFilter("checked_out");
        setMoneyChip("follow_up");
      },
    },
    {
      id: "unassigned",
      label: "Unassigned",
      value: unassignedCount,
      tone: unassignedCount > 0 ? "brass" : "ink",
      active: moneyChip === "unassigned",
      title: "Confirmed or held bookings without a room",
      onClick: () => setMoneyChip(moneyChip === "unassigned" ? "none" : "unassigned"),
    },
    {
      id: "holds",
      label: "Holds",
      value: held,
      tone: held > 0 ? "brass" : "ink",
      active: filter === "held",
      onClick: () => {
        setFilter(filter === "held" ? "all" : "held");
        setMoneyChip("none");
      },
    },
    {
      id: "changes",
      label: "Change requests",
      value: pendingChanges,
      tone: pendingChanges > 0 ? "brass" : "ink",
      to: "/agents",
      title: "Agent change requests waiting for the desk",
    },
    {
      id: "agent-dues",
      label:
        agentDuesRows.length === 1
          ? "Agent dues · 1 operator"
          : `Agent dues · ${agentDuesRows.length} operators`,
      value: formatNu(agentDuesTotal),
      tone: agentDuesTotal > 0.5 ? "ruby" : "ink",
      to: "/agents?filter=unpaid",
      title: topAgentsTitle || "No agent dues",
    },
  ];

  const toneClass = (tone: AttentionItem["tone"]) =>
    tone === "ruby"
      ? "text-[var(--hos-ruby)]"
      : tone === "brass"
        ? "text-[var(--hos-brass-ink)]"
        : "text-[var(--hos-ink)]";

  const fieldClass =
    "mt-1 block w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)]";

  const runExport = (kind: "csv" | "print" | "manifest") => {
    setExportOpen(false);
    if (kind === "csv") exportCsv();
    else if (kind === "print") printList();
    else void exportManifest();
  };

  type GroupEntry = Extract<ResListEntry<Stay>, { kind: "group" }>;

  const toggleGroup = (groupId: string) =>
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });

  const memberRowMotion = (nestedIndex?: number) => {
    if (nestedIndex === undefined) return {};
    const style = { boxShadow: "inset 4px 0 0 color-mix(in srgb, var(--hos-brass) 45%, transparent)" };
    if (reduceMotion) return { style };
    return {
      style,
      initial: { opacity: 0, y: -8 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: -6 },
      transition: { duration: 0.18, delay: Math.min(nestedIndex, 8) * 0.03 },
    };
  };

  const groupStatusText = (g: GroupEntry) =>
    Object.entries(g.statusCounts)
      .map(([st, n]) => `${n} ${st === "checked_in" ? "in-house" : st.replace("_", " ")}`)
      .join(" · ");

  const groupMoney = (g: GroupEntry) => {
    if (g.members.every((m) => stayShowsQuote(m))) {
      return { quoted: true, amount: g.members.reduce((n, m) => n + stayQuotedTotal(rooms, m), 0) };
    }
    return { quoted: false, amount: g.members.reduce((n, m) => n + Math.max(0, balances[m.id] ?? 0), 0) };
  };

  const groupHeaderBody = (g: GroupEntry, open: boolean) => (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-brass)_14%,var(--hos-cell))] text-[var(--hos-brass-ink)]">
        <Users className="size-4" strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--hos-ink)]">
          <span className="truncate">{g.name}</span>
          <Badge tone="vip">
            {g.members.length} rooms
          </Badge>
        </span>
        <span className="block truncate text-[11px] text-[var(--hos-ink-3)]">
          {g.agencyName && g.agencyName !== g.name ? `${g.agencyName} · ` : ""}
          {groupStatusText(g)} · {g.roomsAssigned}/{g.members.length} assigned
        </span>
      </span>
      <ChevronDown
        className={`size-4 shrink-0 text-[var(--hos-ink-3)] transition-transform duration-200 motion-reduce:transition-none ${
          open ? "rotate-180" : ""
        }`}
        strokeWidth={2}
        aria-hidden
      />
    </>
  );

  const renderGroupMobile = (g: GroupEntry) => {
    const open = expandedGroups.has(g.groupId);
    const money = groupMoney(g);
    return (
      <li key={`grp-${g.groupId}`}>
        <div className="hos-cell flex w-full flex-col rounded-xl border-l-4 border-l-[var(--hos-brass)] p-3">
          <button
            type="button"
            onClick={() => toggleGroup(g.groupId)}
            aria-expanded={open}
            className="flex w-full min-h-11 items-center gap-2 text-left"
            data-testid="res-group-toggle"
          >
            {groupHeaderBody(g, open)}
          </button>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--hos-ink-3)]">
            <span className="tabular-nums">
              {g.checkIn} → {g.checkOut}
            </span>
            <span className="tabular-nums font-semibold text-[var(--hos-ink)]">
              {money.quoted ? <QuotedNu amount={money.amount} /> : <>Due {formatNu(money.amount)}</>}
            </span>
            <Button size="sm" variant="ghost" className="!min-h-9" onClick={() => navigate(`/groups?id=${g.groupId}`)}>
              Open group
            </Button>
          </div>
          <AnimatePresence initial={false}>
            {open ? (
              <motion.ul
                key="members"
                className="m-0 mt-2 grid list-none gap-2 overflow-hidden p-0"
                initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut" }}
              >
                {g.members.map((m) => renderMobileStay(m))}
              </motion.ul>
            ) : null}
          </AnimatePresence>
        </div>
      </li>
    );
  };

  const renderGroupDesktop = (g: GroupEntry) => {
    const open = expandedGroups.has(g.groupId);
    const money = groupMoney(g);
    return (
      <Fragment key={`grp-${g.groupId}`}>
        <tr
          className="cursor-pointer bg-[color-mix(in_srgb,var(--hos-brass)_6%,var(--hos-cell))] hover:bg-[color-mix(in_srgb,var(--hos-brass)_11%,var(--hos-cell))]"
          onClick={() => toggleGroup(g.groupId)}
          data-testid="res-group-row"
        >
          <td className="border-l-4 border-l-[var(--hos-brass)] px-3 py-2.5" colSpan={3}>
            <button
              type="button"
              aria-expanded={open}
              onClick={(e) => {
                e.stopPropagation();
                toggleGroup(g.groupId);
              }}
              className="flex w-full items-center gap-2.5 text-left"
              data-testid="res-group-toggle"
            >
              {groupHeaderBody(g, open)}
            </button>
          </td>
          <td className="px-3 py-2.5 tabular-nums text-[var(--hos-ink-2)]">
            {g.checkIn} → {g.checkOut}
          </td>
          <td className="px-3 py-2.5 font-mono text-[var(--hos-ink-2)]">
            {g.roomsAssigned}/{g.members.length}
          </td>
          <td className="px-3 py-2.5 text-[11px] text-[var(--hos-teal)]">{g.agencyName ?? "—"}</td>
          <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
            {money.quoted ? (
              <QuotedNu amount={money.amount} />
            ) : (
              <span className={money.amount > 0.5 ? "text-[var(--hos-ruby)]" : "text-[var(--hos-ink-3)]"}>
                {formatNu(money.amount)}
              </span>
            )}
          </td>
          <td className="px-3 py-2.5 text-right">
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/groups?id=${g.groupId}`);
              }}
            >
              Open group
            </Button>
          </td>
        </tr>
        <AnimatePresence initial={false}>
          {open ? g.members.map((m, i) => renderDesktopStay(m, i)) : null}
        </AnimatePresence>
      </Fragment>
    );
  };

  const renderMobileStay = (s: Stay) => {
                  const bal = balances[s.id] ?? 0;
                  const paid = paidById[s.id] ?? 0;
                  const flag = FLAG[s.nationality] ?? "🏳️";
                  return (
                    <li key={s.id}>
                      <div className="hos-cell flex min-h-12 w-full flex-col gap-2 rounded-xl p-3">
                        <button
                          type="button"
                          onClick={() => openStay(s.id)}
                          className="flex w-full flex-col gap-2 text-left"
                        >
                          <div className="flex items-center gap-2">
                            <div className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-ink)_6%,var(--hos-cell))] text-[10px] font-bold text-[var(--hos-ink-2)]">
                              {initials(s.guestName)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1 font-semibold text-[var(--hos-ink)]">
                                <span className="truncate">{s.guestName}</span>
                                <span>{flag}</span>
                              </div>
                              <div className="font-mono text-[10px] text-[var(--hos-primary)]">
                                {s.confirmationNo}
                              </div>
                            </div>
                            <Badge tone={statusTone(s.status, bal > 0.5)}>
                              {s.status.replace("_", " ")}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--hos-ink-3)]">
                            <span className="tabular-nums">
                              {s.checkIn} → {s.checkOut}
                            </span>
                            <span>
                              {s.roomNumber ? `Rm ${s.roomNumber}` : "unassigned"}
                              {s.agencyName ? ` · ${s.agencyName}` : ""}
                            </span>
                            <span
                              className={`tabular-nums font-semibold ${
                                bal > 0 ? "text-[var(--hos-ruby)]" : "text-[var(--hos-ink)]"
                              }`}
                            >
                              {stayShowsQuote(s) ? (
                                <QuotedNu amount={stayQuotedTotal(rooms, s)} />
                              ) : (
                                <>Due {formatNu(bal)}</>
                              )}
                            </span>
                          </div>
                          <PaidUnpaidBar paid={paid} unpaid={bal} showLabels={false} />
                        </button>
                        <div className="flex flex-wrap gap-2">
                          {["confirmed", "held"].includes(s.status) && s.roomId ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="!min-h-11 flex-1"
                              onClick={() => {
                                void (async () => {
                                  const res = await checkIn(s.id);
                                  if (!res.ok) toast.error(res.error);
                                  else
                                    toast.success(
                                      `Checked in · Rm ${s.roomNumber}`,
                                    );
                                })();
                              }}
                            >
                              Check-in
                            </Button>
                          ) : null}
                          {s.status === "checked_in" ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="!min-h-11 flex-1"
                              onClick={() => {
                                void (async () => {
                                  const res = await checkOut(s.id);
                                  if (!res.ok) toast.error(res.error);
                                  else toast.success("Checked out");
                                })();
                              }}
                            >
                              Check-out
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="!min-h-11 flex-1"
                            onClick={() => openStay(s.id)}
                          >
                            Folio
                          </Button>
                          {s.source === "agent" && bal > 0.5 ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="!min-h-11"
                              onClick={() =>
                                navigate(
                                  `/agents?filter=unpaid&agent=${encodeURIComponent(
                                    s.agencyName ?? "",
                                  )}&print=1`,
                                )
                              }
                            >
                              Statement
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
  };

  const renderDesktopStay = (s: Stay, nestedIndex?: number) => {
                      const bal = balances[s.id] ?? 0;
                      const paid = paidById[s.id] ?? 0;
                      const flag = FLAG[s.nationality] ?? "🏳️";
                      const follow = isCheckoutUnpaid(s, bal);
                      return (
                        <motion.tr
                          key={s.id}
                          {...memberRowMotion(nestedIndex)}
                          className="group hover:bg-[color-mix(in_srgb,var(--hos-primary)_4%,transparent)]"
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-ink)_6%,var(--hos-cell))] text-[10px] font-bold text-[var(--hos-ink-2)]">
                                {initials(s.guestName)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1 font-semibold text-[var(--hos-ink)]">
                                  <span className="truncate">{s.guestName}</span>
                                  <span title={s.nationality}>{flag}</span>
                                  {s.vip ? <Badge tone="vip">VIP</Badge> : null}
                                  {follow ? <Badge tone="danger">Follow-up</Badge> : null}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono font-semibold text-[var(--hos-primary)]">
                            {s.confirmationNo}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge tone={statusTone(s.status, bal > 0.5)}>
                              {s.status.replace("_", " ")}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 tabular-nums text-[var(--hos-ink-2)]">
                            {s.checkIn} → {s.checkOut}
                          </td>
                          <td className="px-3 py-2.5">
                            {s.roomNumber ? (
                              <span className="rounded-md bg-[color-mix(in_srgb,var(--hos-primary)_10%,transparent)] px-2 py-0.5 font-mono font-bold text-[var(--hos-primary)]">
                                {s.roomNumber}
                              </span>
                            ) : (
                              <span className="text-[var(--hos-ruby)]">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-[var(--hos-ink-2)]">
                            <div className="capitalize">{s.source.replace("_", " ")}</div>
                            {s.agencyName ? (
                              <div className="text-[10px] text-[var(--hos-teal)]">
                                {s.agencyName}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {stayShowsQuote(s) ? (
                              <div className="font-semibold">
                                <QuotedNu amount={stayQuotedTotal(rooms, s)} />
                              </div>
                            ) : (
                              <div
                                className={`font-semibold ${
                                  bal > 0.5 ? "text-[var(--hos-ruby)]" : "text-[var(--hos-ink-3)]"
                                }`}
                              >
                                {formatNu(bal)}
                              </div>
                            )}
                            {paid > 0.5 ? (
                              <div className="text-[11px] text-[var(--hos-ink-3)]">
                                paid {formatNu(paid)}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="flex justify-end gap-1 opacity-90">
                              {["confirmed", "held"].includes(s.status) && s.roomId ? (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void (async () => {
                                      const res = await checkIn(s.id);
                                      if (!res.ok) toast.error(res.error);
                                      else
                                        toast.success(
                                          `Checked in · Rm ${s.roomNumber}`,
                                        );
                                    })();
                                  }}
                                >
                                  Check-in
                                </Button>
                              ) : null}
                              {s.source === "agent" && bal > 0.5 ? (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigate(
                                      `/agents?filter=unpaid&agent=${encodeURIComponent(
                                        s.agencyName ?? "",
                                      )}&print=1`,
                                    );
                                  }}
                                >
                                  Statement
                                </Button>
                              ) : null}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openStay(s.id);
                                }}
                              >
                                Open
                              </Button>
                            </div>
                          </td>
                        </motion.tr>
                      );
  };

  return (
    <ModuleFrame
      title="Reservations"
      actions={
        <div className="relative" ref={exportRef}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setExportOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={exportOpen}
          >
            <Download className="size-3.5" strokeWidth={2} aria-hidden />
            Export
            <ChevronDown className="size-3.5" strokeWidth={2} aria-hidden />
          </Button>
          {exportOpen ? (
            <div
              role="menu"
              className="absolute right-0 top-[calc(100%+6px)] z-20 min-w-[190px] rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-1 shadow-[0_10px_28px_rgba(0,0,0,0.14)]"
            >
              {(
                [
                  ["csv", "Download CSV"],
                  ["print", "Print list"],
                  ["manifest", "Tourist manifest (CSV)"],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  role="menuitem"
                  onClick={() => runExport(kind)}
                  className="block w-full rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[var(--hos-ink)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_8%,transparent)] focus-visible:bg-[color-mix(in_srgb,var(--hos-primary)_8%,transparent)]"
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          role="group"
          aria-label="Needs attention"
          className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--hos-line)] bg-[var(--hos-line)] sm:grid-cols-3 xl:grid-cols-6"
        >
          {attention.map((a) => {
            const cellClass = `flex min-h-[58px] flex-col justify-center gap-0.5 px-3.5 py-2.5 text-left no-underline transition-colors ${
              a.active
                ? "bg-[color-mix(in_srgb,var(--hos-primary)_10%,var(--hos-cell))] shadow-[inset_0_-2px_0_var(--hos-primary)]"
                : "bg-[var(--hos-cell)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_5%,var(--hos-cell))]"
            }`;
            const body = (
              <>
                <span className="text-[11.5px] font-medium text-[var(--hos-ink-3)]">
                  {a.label}
                  {a.to ? " ›" : ""}
                </span>
                <span
                  className={`text-[17px] font-semibold leading-tight tabular-nums ${toneClass(a.tone)}`}
                >
                  {a.value}
                </span>
              </>
            );
            return a.to ? (
              <Link key={a.id} to={a.to} className={cellClass} title={a.title}>
                {body}
              </Link>
            ) : (
              <button
                key={a.id}
                type="button"
                className={cellClass}
                onClick={a.onClick}
                aria-pressed={a.active}
                title={a.title}
              >
                {body}
              </button>
            );
          })}
        </div>

        <GlassPanel className="flex flex-col gap-3 p-3.5">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <MorphTabs
              glowId="activeTabGlow"
              value={filter}
              onChange={setFilter}
              items={FILTERS}
              size="sm"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.blur();
              }}
              placeholder="Guest, ref, room, group, phone, agency"
              aria-label="Search reservations"
              className="min-w-0 flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-[13px] text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)]"
            />
            <Button
              size="sm"
              variant={filtersOpen || panelFilterCount > 0 ? "secondary" : "ghost"}
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              aria-controls="res-filters-panel"
            >
              <SlidersHorizontal className="size-3.5" strokeWidth={2} aria-hidden />
              Filters{panelFilterCount > 0 ? ` · ${panelFilterCount}` : ""}
            </Button>
          </div>

          {filtersOpen ? (
            <div
              id="res-filters-panel"
              className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-ink)_3%,var(--hos-cell))] p-3 md:grid-cols-5"
            >
              <label className="text-[11.5px] font-medium text-[var(--hos-ink-3)]">
                Source
                <select
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                  className={fieldClass}
                >
                  <option value="all">All sources</option>
                  <option value="direct">Direct</option>
                  <option value="walk_in">Walk-in</option>
                  <option value="agent">Agent</option>
                  <option value="ota">OTA</option>
                </select>
              </label>
              <label className="text-[11.5px] font-medium text-[var(--hos-ink-3)]">
                Agency
                <select
                  value={agentFilter}
                  onChange={(e) => setAgentFilter(e.target.value)}
                  className={fieldClass}
                >
                  <option value="all">All agencies</option>
                  {agencies.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[11.5px] font-medium text-[var(--hos-ink-3)]">
                From
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className={fieldClass}
                />
              </label>
              <label className="text-[11.5px] font-medium text-[var(--hos-ink-3)]">
                To
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className={fieldClass}
                />
              </label>
              <label className="text-[11.5px] font-medium text-[var(--hos-ink-3)]">
                Sort by
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as ResSortKey)}
                  className={fieldClass}
                >
                  {(Object.keys(SORT_LABEL) as ResSortKey[]).map((k) => (
                    <option key={k} value={k}>
                      {SORT_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="col-span-2 flex flex-wrap items-center gap-2 md:col-span-5">
                <span className="text-[11.5px] font-medium text-[var(--hos-ink-3)]">Stay dates</span>
                <Button size="sm" variant="ghost" onClick={() => setDatePreset("today")}>
                  Today
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDatePreset("tomorrow")}>
                  Tomorrow
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDatePreset("week")}>
                  Next 7 days
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setMoneyChip(moneyChip === "agent_only" ? "none" : "agent_only")} aria-pressed={moneyChip === "agent_only"}>
                  Agent bookings only
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {activeFilters.map((f) => (
              <span
                key={f.id}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] py-1 pl-3 pr-1 text-[12px] font-medium text-[var(--hos-ink-2)]"
              >
                {f.label}
                <button
                  type="button"
                  onClick={f.clear}
                  aria-label={`Remove filter: ${f.label}`}
                  className="inline-flex size-5 items-center justify-center rounded-full text-[var(--hos-ink-3)] hover:bg-[color-mix(in_srgb,var(--hos-ink)_8%,transparent)] hover:text-[var(--hos-ink)]"
                >
                  <X className="size-3" strokeWidth={2.2} aria-hidden />
                </button>
              </span>
            ))}
            {activeFilters.length > 0 || filter !== "all" || query ? (
              <button
                type="button"
                onClick={clearFilters}
                className="text-[12px] font-semibold text-[var(--hos-primary)] hover:underline"
              >
                Clear all
              </button>
            ) : null}
            <p className="m-0 ml-auto text-[12px] font-medium tabular-nums text-[var(--hos-ink-3)]">
              {filtered.length === 1 ? "1 reservation" : `${filtered.length} reservations`}
              {viewUnpaid > 0.5 ? ` · ${formatNu(viewUnpaid)} unpaid` : ""}
            </p>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No reservations match"
              description="Clear filters or create a booking with Fast Book."
              action={
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                  <Button size="sm" onClick={() => openFastBook()}>
                    Fast Book
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              <ul className="m-0 grid list-none gap-2 p-0 lg:hidden">
                {entries.map((entry) =>
                  entry.kind === "group" ? renderGroupMobile(entry) : renderMobileStay(entry.stay),
                )}
              </ul>

              <div className="hidden overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] lg:block">
                <table className="w-full min-w-[880px] text-left text-[12.5px]">
                  <thead className="sticky top-0 z-[1] bg-[var(--hos-cell)]">
                    <tr className="border-b border-[var(--hos-line)] text-[11.5px] font-medium text-[var(--hos-ink-3)]">
                      <th className="px-3 py-2.5">Guest</th>
                      <th className="px-3 py-2.5">Conf #</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">In → Out</th>
                      <th className="px-3 py-2.5">Room</th>
                      <th className="px-3 py-2.5">Source / Agent</th>
                      <th className="px-3 py-2.5 text-right">Balance</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hos-line)]">
                    {entries.map((entry) =>
                      entry.kind === "group"
                        ? renderGroupDesktop(entry)
                        : renderDesktopStay(entry.stay),
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </GlassPanel>
      </div>
    </ModuleFrame>
  );
}
