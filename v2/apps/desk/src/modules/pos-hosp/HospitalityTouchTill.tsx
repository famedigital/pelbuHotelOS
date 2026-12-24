/**
 * Hospitality Command Till — floor + ticket; menu via Alt+L sidebar.
 * Live pulse ~0.9s · blink + voice on QR orders.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  ChevronUp,
  LayoutGrid,
  Map as FloorMapIcon,
  Receipt,
  Wallet,
  Wine,
} from "lucide-react";
import { fetchCountCurrent, type BarStaff, type CountItem } from "../../lib/bar-stock-api";
import { BarIssuePanel } from "../bar-stock/BarIssuePanel";
import { type AmbientTable } from "./AmbientTableStrip";
import { FloorTableBoard } from "./FloorTableBoard";
import {
  filterTablesByStat,
  floorStatTitle,
  type FloorStatFilter,
} from "./FloorLiveStatsBar";
import { FloorTableDetailModal } from "./FloorTableDetailModal";
import { DishAddSlideOver } from "./DishAddSlideOver";
import { DishFindSheet } from "./DishFindSheet";
import {
  HospitalityChangeSheet,
  type ChangeTarget,
} from "./HospitalityChangeSheet";
import {
  HospitalityVoidSheet,
  type VoidTarget,
} from "./HospitalityVoidSheet";
import {
  HospitalityPaySheet,
  type HospitalityPayConfirmPayload,
} from "./HospitalityPaySheet";
import { HospitalityTicketPane } from "./HospitalityTicketPane";
import { tillDockShell, tillHospCanvas } from "./till-chrome";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";
import { speakFloorEvent } from "../../lib/pos-hosp/floor-voice";
import {
  fireFloorOrderBurst,
  floorBurstMs,
  type FloorBurstKind,
} from "../../lib/pos-hosp/floor-order-burst";
import { summarizeFloorLive } from "../../lib/pos-hosp/floor-live-stats";
import {
  nextPulseFailStreak,
  shouldFloorSafetyOrPulsePull,
  shouldForceFloorPullAfterPulseFail,
} from "../../lib/pos-hosp/floor-pulse-sync";
import { isActiveFloorTable } from "../../lib/pos-hosp/table-stage";
import { printHtml } from "../../lib/pos-hosp/print-html";
import {
  buildKotTicketHtml,
  type KotStation,
  type KotTicketInput,
} from "../../lib/pos-hosp/kot-ticket";
import { KotPrintModal } from "./KotPrintModal";
import {
  ackTableServiceApi,
  addDish,
  cancelCheckLineApi,
  changeCheckLineApi,
  clearUnfiredCheckApi,
  fireCheckApi,
  reprintKotApi,
  moveCheckToTableApi,
  voidCheckLineApi,
  floorTablesToAmbient,
  openCheck,
  pullFloor,
  pullFloorPulse,
  reviewPendingApi,
  tenderCheckApi,
  fetchHospitalityPartiesApi,
  type HospitalityPartyDto,
  type FireSlipDto,
  type FloorCheckDto,
  type FloorMenuDto,
} from "../../lib/pos-hosp/hospitality-client";
import { deliverPosBill } from "../../lib/pos-bill-output";
import { useFnbStore } from "../../lib/fnb-store";
import { useFrontOfficeStore } from "../../lib/front-office-store";
import { newIdempotencyKey } from "../../lib/api";
import type { HospitalityInHouseRoom } from "./HospitalityPaySheet";

type Props = {
  propertyId: string;
  compact?: boolean;
  /** PgUp — open recent bills (reprint). */
  onRecent?: () => void;
};

type MobilePane = "ticket" | "floor";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TENDER_LABEL: Record<string, string> = {
  cash: "Cash",
  rma_qr: "mBoB / QR",
  card: "Card",
  room_charge: "Room charge",
  city_ledger: "Credit",
};

export function HospitalityTouchTill({ propertyId, compact, onRecent }: Props) {
  const orgId = propertyId;
  const reduceMotion = useReducedMotion();
  const hideAmounts = false;
  const stays = useFrontOfficeStore((s) => s.stays);
  const inHouseRooms = useMemo<HospitalityInHouseRoom[]>(
    () =>
      stays
        .filter(
          (s) =>
            s.status === "checked_in" &&
            typeof s.apiBookingId === "string" &&
            UUID_RE.test(s.apiBookingId),
        )
        .map((s) => ({
          bookingId: s.apiBookingId as string,
          roomNumber: s.roomNumber || "—",
          guestName: s.guestName || "Guest",
        }))
        .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })),
    [stays],
  );
  const [tables, setTables] = useState<AmbientTable[]>([]);
  const [menu, setMenu] = useState<FloorMenuDto[]>([]);
  const [checks, setChecks] = useState<FloorCheckDto[]>([]);
  const [shopName, setShopName] = useState("Restaurant");
  const [paidToday, setPaidToday] = useState(0);
  const [activeTableId, setActiveTableId] = useState<string | null>(null);
  const [activeCheckId, setActiveCheckId] = useState<string | null>(null);
  const [fireStatus, setFireStatus] = useState("");
  const [firing, setFiring] = useState(false);
  const [reprinting, setReprinting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [moveTableOpen, setMoveTableOpen] = useState(false);
  const [barLogOpen, setBarLogOpen] = useState(false);
  const [barLists, setBarLists] = useState<{ items: CountItem[]; staff: BarStaff[] } | null>(null);
  const [barLogErr, setBarLogErr] = useState("");
  const [movingTable, setMovingTable] = useState(false);
  const [ask, setAsk] = useState<FloorMenuDto | null>(null);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [pane, setPane] = useState<MobilePane>("floor");
  const [menuOpen, setMenuOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [waSendUrl, setWaSendUrl] = useState("");
  const [payParties, setPayParties] = useState<HospitalityPartyDto[]>([]);
  useEffect(() => {
    if (!payOpen || !orgId) return;
    let alive = true;
    void fetchHospitalityPartiesApi(orgId).then((r) => {
      if (alive && r.ok) setPayParties(r.parties);
    });
    return () => {
      alive = false;
    };
  }, [payOpen, orgId]);
  const [payBusy, setPayBusy] = useState(false);
  const [payErr, setPayErr] = useState("");
  const [payStockShort, setPayStockShort] = useState(false);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const [changeTarget, setChangeTarget] = useState<ChangeTarget | null>(null);
  const [changeBusy, setChangeBusy] = useState(false);
  const [changeErr, setChangeErr] = useState("");
  const [voidTarget, setVoidTarget] = useState<VoidTarget | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidErr, setVoidErr] = useState("");
  const [kotTicket, setKotTicket] = useState<KotTicketInput | null>(null);
  const [kotOpen, setKotOpen] = useState(false);
  const [detailFilter, setDetailFilter] = useState<FloorStatFilter | null>(null);
  const [detailTableId, setDetailTableId] = useState<string | null>(null);
  const [orderBurst, setOrderBurst] = useState<{
    kind: FloorBurstKind;
    tableLabel: string;
    until: number;
  } | null>(null);
  const kotQueueRef = useRef<KotTicketInput[]>([]);
  /** Stable per attempt — a double tap or retry replays the same server write. */
  const addKeyRef = useRef<string | null>(null);
  const payKeyRef = useRef<string | null>(null);
  const resumeMenuRef = useRef(false);
  const activeCheckIdRef = useRef<string | null>(null);
  const activeTableIdRef = useRef<string | null>(null);
  const askRef = useRef<FloorMenuDto | null>(null);
  const payOpenRef = useRef(false);
  const menuOpenRef = useRef(false);
  const prevPendingRef = useRef<Map<string, number>>(new Map());
  const prevBilledRef = useRef<Set<string>>(new Set());
  const prevServiceRef = useRef<Map<string, number>>(new Map());
  const pulseRef = useRef("");
  const primedLiveRef = useRef(false);
  askRef.current = ask;
  payOpenRef.current = payOpen;
  menuOpenRef.current = menuOpen;
  activeCheckIdRef.current = activeCheckId;
  activeTableIdRef.current = activeTableId;

  function triggerBurst(kind: FloorBurstKind, tableLabel: string) {
    const until = Date.now() + floorBurstMs(Boolean(reduceMotion));
    if (until <= Date.now()) return;
    fireFloorOrderBurst(kind);
    setOrderBurst({ kind, tableLabel, until });
    window.setTimeout(() => {
      setOrderBurst((cur) => (cur && cur.until <= Date.now() + 50 ? null : cur));
    }, floorBurstMs(Boolean(reduceMotion)) + 80);
  }

  function applyAlerts(next: AmbientTable[], prevPending: Map<string, number>, announce: boolean) {
    const now = Date.now();
    const alertMs = reduceMotion ? 0 : 14_000;
    return next.map((t) => {
      const was = prevPending.get(t.id) ?? 0;
      const pending = t.pendingCount ?? 0;
      const svcAt = t.serviceCall?.at ?? 0;
      const prevSvc = prevServiceRef.current.get(t.id) ?? 0;
      if (announce && svcAt > prevSvc && t.serviceCall) {
        const kind: FloorBurstKind = t.serviceCall.kind === "water" ? "water" : "waiter";
        speakFloorEvent(kind, t.label);
        triggerBurst(kind, t.label);
        prevServiceRef.current.set(t.id, svcAt);
        return { ...t, alertUntil: now + alertMs };
      }
      if (svcAt > 0) prevServiceRef.current.set(t.id, Math.max(prevSvc, svcAt));
      else prevServiceRef.current.delete(t.id);
      if (announce && pending > was && alertMs > 0) {
        speakFloorEvent("qr_order", t.label);
        triggerBurst("qr_order", t.label);
        return { ...t, alertUntil: now + alertMs };
      }
      if (announce && t.stage === "bill" && !prevBilledRef.current.has(t.id)) {
        speakFloorEvent("bill", t.label);
        triggerBurst("bill", t.label);
        prevBilledRef.current.add(t.id);
        return { ...t, alertUntil: now + alertMs };
      }
      if (t.stage === "bill") prevBilledRef.current.add(t.id);
      else prevBilledRef.current.delete(t.id);
      return t;
    });
  }

  async function refresh() {
    const floor = await pullFloor(orgId);
    if (!floor.ok) {
      setErr(floor.error);
      return;
    }
    setErr("");
    const ambient = floorTablesToAmbient(floor.tables, floor.openChecks);
    const announce = primedLiveRef.current;
    const prev = prevPendingRef.current;
    const withAlert = applyAlerts(ambient, prev, announce);
    const nextPending = new Map<string, number>();
    for (const t of ambient) nextPending.set(t.id, t.pendingCount ?? 0);
    prevPendingRef.current = nextPending;
    primedLiveRef.current = true;
    setTables((prevTables) =>
      withAlert.map((t) => {
        const old = prevTables.find((p) => p.id === t.id);
        if (old?.alertUntil && old.alertUntil > Date.now() && !t.alertUntil) {
          return { ...t, alertUntil: old.alertUntil };
        }
        return t;
      }),
    );
    setMenu(floor.menu.filter((m) => m.available));
    setChecks(floor.openChecks);
    if (floor.shopName) setShopName(floor.shopName);
    setPaidToday(Number(floor.paidToday) || 0);
    const curTable = activeTableIdRef.current;
    if (curTable) {
      const t = floor.tables.find((x) => x.id === curTable);
      if (t) setActiveCheckId(t.checkId);
    }
  }

  useEffect(() => {
    void refresh();
    void useFnbStore
      .getState()
      .hydrateCatalog()
      .then((r) => {
        if (!r.ok) toast.error(`Bar stock links not loaded: ${r.error}`);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  /** Live pulse — pull floor when QR/fire/bill fingerprint changes. */
  useEffect(() => {
    let stopped = false;
    let failStreak = 0;
    let lastSafetyPull = 0;
    async function tick() {
      if (stopped) return;
      const r = await pullFloorPulse(orgId);
      if (stopped) return;
      failStreak = nextPulseFailStreak(r.ok, failStreak);
      if (!r.ok) {
        if (shouldForceFloorPullAfterPulseFail(failStreak)) {
          failStreak = 0;
          setFireStatus("Floor sync retry…");
          await refresh();
          window.setTimeout(() => setFireStatus((s) => (s === "Floor sync retry…" ? "" : s)), 1800);
        }
        return;
      }
      const now = Date.now();
      const pulseChanged = r.pulse !== pulseRef.current;
      if (
        shouldFloorSafetyOrPulsePull({
          pulseChanged,
          msSinceSafetyPull: now - lastSafetyPull,
        })
      ) {
        pulseRef.current = r.pulse;
        lastSafetyPull = now;
        await refresh();
      }
    }
    void tick();
    const id = window.setInterval(() => void tick(), 900);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  /** MSI / multi-monitor: refresh floor when the Counter window regains focus. */
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "hidden") return;
      void refresh();
    }
    function onFocus() {
      void refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  const activeCheck = useMemo(
    () => checks.find((c) => c.id === activeCheckId) ?? null,
    [checks, activeCheckId],
  );
  const tableLabel =
    tables.find((t) => t.id === activeTableId)?.label ||
    activeCheck?.tableName ||
    "";
  const channel = activeCheck?.channel || "dine-in";
  const placeReady = Boolean(activeCheckId || activeTableId);

  const unfiredCount =
    activeCheck?.lines
      .filter((l) => l.lineStatus === "approved")
      .reduce((n, l) => n + Math.max(0, l.qty - l.firedQty), 0) ?? 0;

  const approvedLines = activeCheck?.lines.filter((l) => l.lineStatus === "approved") ?? [];
  const dueNu = activeCheck?.dueNu ?? 0;

  function openAllMenu() {
    playMechanicalClick();
    if (!placeReady) {
      setErr("Choose a table or Takeaway first");
      if (compact) setPane("floor");
      return;
    }
    setErr("");
    setMenuOpen(true);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (menuOpenRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          setMenuOpen(false);
        }
        return;
      }
      if (askRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeDish({ resumeMenu: resumeMenuRef.current });
        }
        return;
      }
      // F10 while Pay open → settle (grocery tender parity).
      if (payOpenRef.current && e.key === "F10") {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("hos:hosp-pay-confirm"));
        return;
      }
      if (payOpenRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setPayOpen(false);
          setPayErr("");
        }
        return;
      }

      const altL = e.altKey && e.code === "KeyL";
      const ctrlK = (e.ctrlKey || e.metaKey) && e.code === "KeyK";
      if (altL || ctrlK) {
        e.preventDefault();
        e.stopPropagation();
        openAllMenu();
        return;
      }
      // Alt+S opens Pay; F10 opens Pay (or settles when sheet already open — above).
      if (e.key === "F10" || (e.altKey && e.code === "KeyS")) {
        e.preventDefault();
        e.stopPropagation();
        openPay();
      }
      if (e.key === "PageUp" && onRecent) {
        e.preventDefault();
        e.stopPropagation();
        onRecent();
      }
    }
    function onHospAltL() {
      openAllMenu();
    }
    function onHospTender() {
      if (payOpenRef.current) {
        window.dispatchEvent(new CustomEvent("hos:hosp-pay-confirm"));
        return;
      }
      openPay();
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("hos:hosp-alt-l", onHospAltL);
    window.addEventListener("hos:hosp-tender", onHospTender);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("hos:hosp-alt-l", onHospAltL);
      window.removeEventListener("hos:hosp-tender", onHospTender);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, placeReady, onRecent]);

  async function ensureCheck(): Promise<string | null> {
    if (activeCheckIdRef.current) return activeCheckIdRef.current;
    if (!activeTableIdRef.current) {
      setErr("Choose a table or Takeaway first");
      toast.error("Choose a table or Takeaway first");
      return null;
    }
    const r = await openCheck(orgId, {
      tableId: activeTableIdRef.current,
      channel: "dine-in",
    });
    if (!r.ok) {
      setErr(r.error);
      toast.error(`Could not open the table: ${r.error}`);
      return null;
    }
    setActiveCheckId(r.checkId);
    activeCheckIdRef.current = r.checkId;
    await refresh();
    return r.checkId;
  }

  function openDish(dish: FloorMenuDto) {
    playMechanicalClick();
    addKeyRef.current = newIdempotencyKey();
    setAsk(dish);
    setQty(1);
    setNote("");
  }

  function closeDish(opts?: { resumeMenu?: boolean }) {
    setAsk(null);
    setQty(1);
    setNote("");
    const resume = opts?.resumeMenu ?? resumeMenuRef.current;
    if (resume) {
      resumeMenuRef.current = true;
      setMenuOpen(true);
    } else {
      resumeMenuRef.current = false;
    }
  }

  async function confirmAdd() {
    if (!ask || adding) return;
    const dish = ask;
    const prep = note;
    const addQty = Math.max(1, qty);
    const key = addKeyRef.current ?? newIdempotencyKey();
    addKeyRef.current = key;
    setAdding(true);
    const checkId = await ensureCheck();
    if (!checkId) {
      setAdding(false);
      return;
    }
    const r = await addDish(orgId, checkId, {
      menuItemId: dish.id,
      qty: addQty,
      note: prep,
      idempotencyKey: key,
    });
    setAdding(false);
    if (!r.ok) {
      setErr(r.error);
      toast.error(r.error);
      return;
    }
    addKeyRef.current = null;
    setErr("");
    // Keep Alt+L loop open after Enter (grocery Find parity).
    closeDish({ resumeMenu: true });
    await refresh();
    if (compact) setPane("ticket");
  }

  function slipToKot(slip: FireSlipDto, sequence: number): KotTicketInput {
    const station: KotStation =
      slip.station === "bar" || slip.kind === "bot" ? "bar" : "kitchen";
    const channel = activeCheck?.channel;
    const orderSource =
      slip.orderSource ||
      (channel === "delivery"
        ? "delivery"
        : channel === "takeaway"
          ? "takeaway"
          : "counter");
    return {
      tableLabel: slip.tableName || tableLabel || "Counter",
      station,
      serverName: "Counter",
      sequence,
      status: slip.reprint ? "repeat" : "new",
      shopName: slip.shopName || shopName,
      orderSource,
      lines: (slip.items || []).map((it) => ({
        name: it.name,
        qty: it.qty,
        note: it.note,
        station,
      })),
      paper: "80",
    };
  }

  function openKotBrowserPrint(slips: FireSlipDto[]) {
    const tickets = slips
      .filter((s) => (s.items || []).length > 0)
      .map((s, i) => slipToKot(s, i + 1));
    if (!tickets.length) return;
    kotQueueRef.current = [];
    setKotTicket(tickets[0]!);
    setKotOpen(true);
    // Fire every station slip now — Esc must only dismiss preview, never print the next.
    tickets.forEach((ticket, i) => {
      window.setTimeout(() => {
        printHtml(buildKotTicketHtml(ticket), `KOT ${ticket.tableLabel}`);
      }, 100 + i * 400);
    });
  }

  function onKotClose() {
    kotQueueRef.current = [];
    setKotOpen(false);
    setKotTicket(null);
  }

  function printKotSlips(r: { slips: FireSlipDto[] }, opts?: { reprint?: boolean }) {
    if (!r.slips.length) {
      setFireStatus(opts?.reprint ? "Nothing to reprint" : "Fired");
      return;
    }
    openKotBrowserPrint(r.slips);
    const nos = r.slips.map((s) => s.kotNo).join(", ");
    setFireStatus(opts?.reprint ? `Reprinted · ${nos}` : `Sent to kitchen · ${nos}`);
  }

  async function onFire() {
    const checkId = activeCheckIdRef.current || (await ensureCheck());
    if (!checkId) return;
    setFiring(true);
    setFireStatus("Printing…");
    setErr("");
    const clearStuck = window.setTimeout(() => {
      setFireStatus((s) => (s === "Printing…" ? "Print timed out" : s));
      setFiring(false);
    }, 8000);
    try {
      const r = await fireCheckApi(orgId, checkId);
      setFiring(false);
      if (!r.ok) {
        setFireStatus("");
        setErr(r.error);
        toast.error(r.error);
        speakFloorEvent("kot_failed", tableLabel || "Counter");
        return;
      }
      printKotSlips(r);
      speakFloorEvent("kot_queued", tableLabel || "Counter");
      window.setTimeout(() => setFireStatus(""), 3200);
      await refresh();
    } finally {
      window.clearTimeout(clearStuck);
      setFiring(false);
    }
  }

  async function onReprintKot() {
    const checkId = activeCheckIdRef.current;
    if (!checkId || reprinting || firing) return;
    setReprinting(true);
    setFireStatus("Reprint…");
    setErr("");
    const clearStuck = window.setTimeout(() => {
      setFireStatus((s) => (s === "Reprint…" ? "Print timed out" : s));
      setReprinting(false);
    }, 8000);
    try {
      const r = await reprintKotApi(orgId, checkId);
      if (!r.ok) {
        setFireStatus("");
        setErr(r.error);
        speakFloorEvent("kot_failed", tableLabel || "Counter");
        return;
      }
      printKotSlips(r, { reprint: true });
      speakFloorEvent("kot_queued", tableLabel || "Counter");
      window.setTimeout(() => setFireStatus(""), 3200);
    } finally {
      window.clearTimeout(clearStuck);
      setReprinting(false);
    }
  }

  async function onClearCheck(checkId: string) {
    if (!checkId || clearing) return;
    playMechanicalClick();
    setClearing(true);
    const r = await clearUnfiredCheckApi(orgId, checkId);
    setClearing(false);
    if (!r.ok) {
      setErr(r.error);
      return;
    }
    if (activeCheckIdRef.current === checkId) {
      setActiveCheckId(null);
      activeCheckIdRef.current = null;
    }
    setFireStatus("");
    await refresh();
    if (compact) setPane("floor");
  }

  async function onMoveToTable(toTableId: string) {
    const checkId = activeCheckIdRef.current;
    if (!checkId || movingTable) return;
    playMechanicalClick();
    setMovingTable(true);
    setErr("");
    const r = await moveCheckToTableApi(orgId, checkId, toTableId);
    setMovingTable(false);
    if (!r.ok) {
      setErr(r.error);
      return;
    }
    setMoveTableOpen(false);
    setActiveTableId(toTableId);
    setFireStatus(`Moved → ${r.tableName || "table"}`);
    window.setTimeout(() => setFireStatus(""), 3200);
    await refresh();
  }

  function openPay() {
    playMechanicalClick();
    setPayErr("");
    setPayStockShort(false);
    if (!activeCheck || approvedLines.length === 0) {
      setErr("Add dishes first (Alt+L), then Pay");
      return;
    }
    setErr("");
    payKeyRef.current = newIdempotencyKey();
    setPayOpen(true);
  }

  async function reviewPending(
    approvals: Array<{ lineId: string; decision: "approve" | "reject" }>,
  ) {
    const checkId = activeCheckIdRef.current;
    if (!checkId) return;
    const r = await reviewPendingApi(orgId, checkId, approvals);
    if (!r.ok) {
      setErr(r.error);
      return;
    }
    await refresh();
  }

  async function confirmPay(payload: HospitalityPayConfirmPayload) {
    const checkId = activeCheckIdRef.current;
    if (!checkId) {
      setPayErr("No open ticket");
      return;
    }
    if (payBusy) return;
    const key = payKeyRef.current ?? newIdempotencyKey();
    payKeyRef.current = key;
    setPayBusy(true);
    setPayErr("");
    const r = await tenderCheckApi(orgId, checkId, {
      mop: payload.mop,
      cashGivenNu: payload.cashGivenNu,
      journal: payload.journal,
      partyName: payload.partyName,
      bookingId: payload.bookingId,
      managerPin: payload.managerPin,
      stockOverridePin: payload.stockOverridePin,
      splits: payload.mop === "split" ? payload.splits : undefined,
      idempotencyKey: key,
    });
    setPayBusy(false);
    if (!r.ok) {
      setPayErr(r.error);
      if (r.code === "STOCK_SHORT") setPayStockShort(true);
      toast.error(r.error);
      return;
    }
    payKeyRef.current = null;
    setPayStockShort(false);
    if (!r.replay && r.lines.length > 0) {
      const room = payload.bookingId
        ? inHouseRooms.find((x) => x.bookingId === payload.bookingId)
        : undefined;
      const tenderText = r.legs
        .map((l) => `${TENDER_LABEL[l.tender] ?? l.tender} ${Math.round(l.amount)}`)
        .join(" + ");
      const cashLeg = r.legs.find((l) => l.tender === "cash");
      window.setTimeout(() => {
        try {
          const delivered = deliverPosBill(
            {
              propertyName: r.shopName || shopName,
              title: r.invNo ? "TAX INVOICE" : payload.mop === "room" ? "ROOM CHARGE" : "BILL",
              billNo: r.invNo,
              tableLabel: r.tableName || tableLabel || "Counter",
              roomNumber: room?.roomNumber ?? null,
              guestName: room?.guestName ?? (payload.partyName || null),
              lines: r.lines.map((l) => ({ name: l.name, qty: l.qty, netUnit: l.priceNu })),
              net: r.netNu,
              sc: r.scNu,
              bst: r.gstNu,
              total: r.dueNu,
              tender: tenderText,
              paid: cashLeg ? (payload.cashGivenNu ?? cashLeg.amount) : r.dueNu,
              changeGiven: r.changeNu > 0 ? r.changeNu : null,
              statusLabel: "SETTLED",
            },
            payload.paper,
            payload.whatsappPhone,
          );
          if (!delivered.ok) {
            console.error("[pos-tender] bill output failed", delivered.error);
            toast.error(delivered.error);
            if (delivered.whatsappUrl) setWaSendUrl(delivered.whatsappUrl);
          } else {
            setWaSendUrl("");
          }
        } catch (err) {
          console.error("[pos-tender] bill output failed", err);
          toast.error(err instanceof Error ? err.message : "Could not print or send the bill");
        }
      }, 120);
    }
    setPayOpen(false);
    setActiveCheckId(null);
    activeCheckIdRef.current = null;
    setActiveTableId(null);
    const paidText = r.invNo
      ? `Paid · ${r.invNo}`
      : payload.mop === "room"
        ? "Charged to room folio"
        : "Paid";
    setFireStatus(r.changeNu > 0 ? `${paidText} · Change Nu ${Math.round(r.changeNu)}` : paidText);
    toast.success(paidText);
    window.setTimeout(() => setFireStatus(""), 4000);
    await refresh();
    if (compact) setPane("floor");
  }

  async function confirmChange(input: { menuItemId: string; qty: number }) {
    const checkId = activeCheckIdRef.current;
    const lineId = changeTarget?.lineId;
    if (!checkId || !lineId) {
      setChangeErr("No open ticket");
      return;
    }
    setChangeBusy(true);
    setChangeErr("");
    const r = await changeCheckLineApi(orgId, checkId, lineId, input);
    setChangeBusy(false);
    if (!r.ok) {
      setChangeErr(r.error);
      return;
    }
    setChangeTarget(null);
    setFireStatus(r.printed ? "CHANGE · Queued" : "Changed");
    window.setTimeout(() => setFireStatus(""), 3200);
    await refresh();
  }

  async function confirmVoid(ownerPin: string) {
    const checkId = activeCheckIdRef.current;
    const lineId = voidTarget?.lineId;
    if (!checkId || !lineId) {
      setVoidErr("No open ticket");
      return;
    }
    setVoidBusy(true);
    setVoidErr("");
    const r = await voidCheckLineApi(orgId, checkId, lineId, ownerPin);
    setVoidBusy(false);
    if (!r.ok) {
      setVoidErr(r.error);
      return;
    }
    setVoidTarget(null);
    if (r.slips.length) {
      printKotSlips({ slips: r.slips }, { reprint: true });
      setFireStatus("VOID · Printed");
    } else {
      setFireStatus("Voided");
    }
    window.setTimeout(() => setFireStatus(""), 3200);
    await refresh();
  }

  async function selectTable(id: string) {
    playMechanicalClick();
    setActiveTableId(id);
    setPayOpen(false);
    setErr("");
    const ambient = tables.find((t) => t.id === id);
    if (ambient?.serviceCall) {
      void ackTableServiceApi(orgId, id).then((ack) => {
        if (!ack.ok) toast.error(ack.error);
      });
    }
    prevServiceRef.current.delete(id);
    const fromFloor = checks.find((c) => c.tableId === id);
    if (fromFloor) {
      setActiveCheckId(fromFloor.id);
      if (compact) setPane("ticket");
      // Always re-pull so Approve / fired qty match Chrome (never paint stale checks).
      void refresh();
      return;
    }
    if (ambient?.checkId) {
      setActiveCheckId(ambient.checkId);
      if (compact) setPane("ticket");
      void refresh();
      return;
    }
    const r = await openCheck(orgId, { tableId: id, channel: "dine-in" });
    if (r.ok) {
      setActiveCheckId(r.checkId);
      await refresh();
      if (compact) setPane("ticket");
    } else setErr(r.error);
  }

  const channelHandlers = {
    onWalkIn: () => {
      playMechanicalClick();
      setActiveTableId(null);
      setErr("");
      void openCheck(orgId, { channel: "takeaway" }).then(async (r) => {
        if (r.ok) {
          setActiveCheckId(r.checkId);
          await refresh();
          if (compact) setPane("ticket");
        }
      });
    },
    onTakeaway: () => {
      playMechanicalClick();
      setActiveTableId(null);
      setErr("");
      void openCheck(orgId, { channel: "takeaway" }).then(async (r) => {
        if (r.ok) {
          setActiveCheckId(r.checkId);
          await refresh();
          if (compact) setPane("ticket");
        }
      });
    },
    onDelivery: () => {
      playMechanicalClick();
      setActiveTableId(null);
      setErr("");
      void openCheck(orgId, { channel: "delivery" }).then(async (r) => {
        if (r.ok) {
          setActiveCheckId(r.checkId);
          await refresh();
          if (compact) setPane("ticket");
        }
      });
    },
  };

  const liveTables = tables.filter((t) =>
    isActiveFloorTable({
      id: t.id,
      activeId: activeTableId,
      stage: t.stage,
      pendingCount: t.pendingCount,
      dishCount: t.dishCount,
      unfiredCount: t.unfiredCount,
    }),
  );
  const seatTables = tables.filter((t) => !liveTables.some((l) => l.id === t.id));
  const floorStats = summarizeFloorLive({
    liveTables,
    freeTableCount: seatTables.length,
    paidToday,
  });

  const detailTables = detailTableId
    ? liveTables.filter((t) => t.id === detailTableId)
    : detailFilter
      ? (filterTablesByStat(liveTables, detailFilter) as AmbientTable[])
      : [];
  const detailTitle = detailTableId
    ? `Table ${liveTables.find((t) => t.id === detailTableId)?.label || ""}`
    : detailFilter
      ? floorStatTitle(detailFilter)
      : "Live tables";

  const recentBtn = onRecent ? (
    <button
      type="button"
      data-testid="hospitality-page-up"
      title="Page Up · Recent bills"
      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer dark:bg-white dark:text-slate-900"
      onClick={() => {
        playMechanicalClick();
        onRecent();
      }}
    >
      <ChevronUp className="h-3.5 w-3.5" strokeWidth={2.25} />
      PgUp
    </button>
  ) : null;

  const openBarLog = () => {
    playMechanicalClick();
    setBarLogErr("");
    setBarLogOpen(true);
    void fetchCountCurrent().then((r) => {
      if (!r.ok) {
        setBarLogErr(r.error);
        return;
      }
      setBarLists({ items: r.data.items, staff: r.data.staff });
    });
  };

  const barLogBtn = (
    <button
      type="button"
      data-testid="hospitality-bar-log"
      title="Staff drink / spill / comp — log a bottle out with no bill"
      className="inline-flex items-center gap-1 rounded-xl bg-[color:var(--jewel-saffron)] px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 cursor-pointer"
      onClick={openBarLog}
    >
      <Wine className="h-3.5 w-3.5" strokeWidth={2.25} />
      Bar log
    </button>
  );

  const floorBoard = (
    <FloorTableBoard
      tables={liveTables}
      seatTables={seatTables}
      stats={floorStats}
      activeId={activeTableId}
      hideAmounts={hideAmounts}
      onSelect={(id) => void selectTable(id)}
      onOpenDetail={(id) => {
        playMechanicalClick();
        setDetailFilter(null);
        setDetailTableId(id);
      }}
      onStatFilter={(f) => {
        playMechanicalClick();
        setDetailTableId(null);
        setDetailFilter(f);
      }}
      onClear={(_tableId, checkId) => void onClearCheck(checkId)}
      {...channelHandlers}
    />
  );

  const freeMoveTables = useMemo(
    () =>
      tables
        .filter((t) => !t.checkId && t.id !== activeTableId)
        .slice()
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    [tables, activeTableId],
  );

  const ticket = (
    <HospitalityTicketPane
      check={activeCheck}
      tableLabel={tableLabel || (activeCheck ? "Walk-in" : "Pick a table")}
      fireStatus={fireStatus}
      firing={firing}
      reprinting={reprinting}
      clearing={clearing}
      movingTable={movingTable}
      onFire={() => void onFire()}
      onReprintKot={() => void onReprintKot()}
      onTender={openPay}
      onClear={activeCheck ? () => void onClearCheck(activeCheck.id) : undefined}
      onChangeTable={
        activeCheck
          ? () => {
              setErr("");
              setMoveTableOpen(true);
            }
          : undefined
      }
      onReviewPending={(approvals) => void reviewPending(approvals)}
      onChangeLine={(line) => {
        setChangeErr("");
        setChangeTarget(line);
      }}
      onCancelLine={(lineId) => {
        void (async () => {
          if (!activeCheckId) return;
          const r = await cancelCheckLineApi(orgId, activeCheckId, lineId);
          if (!r.ok) {
            setErr(r.error);
            return;
          }
          await refresh();
        })();
      }}
      onVoidLine={(line) => {
        setVoidErr("");
        setVoidTarget(line);
      }}
      onOpenMenu={openAllMenu}
    />
  );

  const burstLive = orderBurst && orderBurst.until > Date.now();
  const burstTitle =
    orderBurst?.kind === "qr_order"
      ? "New order"
      : orderBurst?.kind === "bill"
        ? "Bill requested"
        : orderBurst?.kind === "water"
          ? "Water"
          : "Waiter";

  const overlays = (
    <>
      {waSendUrl ? (
        <div
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-[80] flex w-[min(92vw,24rem)] -translate-x-1/2 items-center gap-2 rounded-2xl bg-white px-3 py-2.5 shadow-[0_12px_40px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/10 dark:bg-slate-900 dark:ring-white/10"
          data-testid="hospitality-whatsapp-send-bar"
        >
          <a
            href={waSendUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="hospitality-whatsapp-send"
            className="flex-1 rounded-xl bg-[color:var(--jewel-pine)] px-3 py-2.5 text-center text-[13px] font-semibold text-white"
            onClick={() => setWaSendUrl("")}
          >
            Send WhatsApp
          </a>
          <button
            type="button"
            className="rounded-xl px-3 py-2.5 text-[12px] font-semibold text-slate-500"
            onClick={() => setWaSendUrl("")}
          >
            Close
          </button>
        </div>
      ) : null}
      {burstLive ? (
        <button
          type="button"
          data-testid="hospitality-order-burst"
          className="fixed inset-0 z-[420] flex cursor-pointer flex-col items-center justify-center bg-[color:var(--jewel-saffron)]/92 px-6 text-center text-slate-950 animate-pulse"
          onClick={() => {
            setOrderBurst(null);
            if (compact) setPane("floor");
            playMechanicalClick();
          }}
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] opacity-80">
            {burstTitle}
          </p>
          <p className="font-display mt-3 text-5xl font-semibold tracking-tight sm:text-6xl">
            Table {orderBurst!.tableLabel}
          </p>
          <p className="mt-4 text-[14px] font-medium opacity-80">Tap to open floor</p>
        </button>
      ) : null}
      <FloorTableDetailModal
        open={Boolean(detailFilter || detailTableId)}
        title={detailTitle}
        tables={detailTables}
        onClose={() => {
          setDetailFilter(null);
          setDetailTableId(null);
        }}
        onSelect={(id) => void selectTable(id)}
        onClear={(_tableId, checkId) => void onClearCheck(checkId)}
      />
      {barLogOpen ? (
        <div className="fixed inset-0 z-[430] flex flex-col justify-end" data-overlay data-testid="hospitality-bar-log-sheet">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close bar log"
            onClick={() => setBarLogOpen(false)}
          />
          <div className="relative z-10 mx-auto max-h-[min(88dvh,760px)] w-full max-w-xl overflow-y-auto rounded-t-[1.5rem] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl dark:bg-slate-950">
            {barLogErr ? (
              <p className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] font-semibold text-rose-700" role="alert">
                {barLogErr}
              </p>
            ) : null}
            {barLists ? (
              <BarIssuePanel
                items={barLists.items}
                staff={barLists.staff}
                onDone={() => setBarLogOpen(false)}
                onClose={() => setBarLogOpen(false)}
              />
            ) : !barLogErr ? (
              <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-900" aria-busy />
            ) : null}
          </div>
        </div>
      ) : null}
      {moveTableOpen ? (
        <div className="fixed inset-0 z-[430] flex flex-col justify-end" data-overlay data-testid="hospitality-move-table">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close change table"
            onClick={() => setMoveTableOpen(false)}
          />
          <div className="relative z-10 mx-auto max-h-[min(72dvh,560px)] w-full max-w-lg overflow-hidden rounded-t-[1.5rem] bg-white shadow-xl dark:bg-slate-950">
            <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  Change table
                </p>
                <h3 className="font-display truncate text-xl font-semibold text-slate-900 dark:text-white">
                  From {tableLabel || "this table"}
                </h3>
              </div>
              <button
                type="button"
                className="rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-slate-500 cursor-pointer"
                onClick={() => setMoveTableOpen(false)}
              >
                Close
              </button>
            </div>
            <p className="px-4 pb-2 text-[12px] text-slate-500">
              Pick a free table — ticket and kitchen lines move with the party.
            </p>
            <ul className="max-h-[48dvh] space-y-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {freeMoveTables.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    disabled={movingTable}
                    data-testid={`hospitality-move-to-${t.id}`}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3.5 text-left ring-1 ring-slate-900/5 cursor-pointer disabled:opacity-40 dark:bg-slate-900 dark:ring-white/10"
                    onClick={() => void onMoveToTable(t.id)}
                  >
                    <span className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      Table {t.label}
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                      {t.area || "Free"}
                    </span>
                  </button>
                </li>
              ))}
              {!freeMoveTables.length ? (
                <li className="px-3 py-10 text-center text-sm text-slate-400">
                  No free tables right now
                </li>
              ) : null}
            </ul>
          </div>
        </div>
      ) : null}
      <KotPrintModal
        open={kotOpen}
        ticket={kotTicket}
        autoPrint={false}
        onClose={onKotClose}
      />
      <DishFindSheet
        open={menuOpen && !ask}
        dishes={menu}
        onPick={(d) => {
          resumeMenuRef.current = true;
          setMenuOpen(false);
          openDish(d);
        }}
        onClose={() => {
          resumeMenuRef.current = false;
          setMenuOpen(false);
        }}
      />
      <DishAddSlideOver
        open={Boolean(ask)}
        dishName={ask?.name || ""}
        priceNu={ask?.priceNu || 0}
        station={ask?.station}
        tableLabel={tableLabel || "Walk-in"}
        qty={qty}
        note={note}
        busy={adding}
        onQty={setQty}
        onNote={setNote}
        onCancel={() => closeDish({ resumeMenu: resumeMenuRef.current })}
        onConfirm={() => void confirmAdd()}
      />
      <HospitalityPaySheet
        open={payOpen}
        tableLabel={tableLabel}
        channel={channel}
        dueNu={dueNu}
        lineCount={approvedLines.length}
        parties={payParties}
        rooms={inHouseRooms}
        busy={payBusy}
        error={payErr}
        stockShort={payStockShort}
        onClose={() => {
          setPayOpen(false);
          setPayErr("");
          setPayStockShort(false);
        }}
        onPickTable={() => {
          setPayOpen(false);
          setPane("floor");
        }}
        onCreateParty={async (input) => {
          const name = input.name.trim();
          if (!name) return { ok: false, error: "Customer name required" };
          const party: HospitalityPartyDto = {
            id: name,
            name,
            mobile: input.mobile?.trim() ?? "",
            outstandingNu: 0,
          };
          setPayParties((prev) => (prev.some((p) => p.id === name) ? prev : [party, ...prev]));
          return { ok: true, party };
        }}
        onConfirm={(payload) => void confirmPay(payload)}
      />
      <HospitalityChangeSheet
        open={Boolean(changeTarget)}
        target={changeTarget}
        menu={menu}
        tableLabel={tableLabel || "Walk-in"}
        busy={changeBusy}
        error={changeErr}
        onClose={() => {
          setChangeTarget(null);
          setChangeErr("");
        }}
        onConfirm={(input) => void confirmChange(input)}
      />
      <HospitalityVoidSheet
        open={Boolean(voidTarget)}
        target={voidTarget}
        tableLabel={tableLabel || "Walk-in"}
        busy={voidBusy}
        error={voidErr}
        onClose={() => {
          setVoidTarget(null);
          setVoidErr("");
        }}
        onConfirm={(pin) => void confirmVoid(pin)}
      />
    </>
  );

  if (compact) {
    const dock: Array<{
      label: string;
      icon: typeof FloorMapIcon;
      next: MobilePane | null;
      pay?: boolean;
      menu?: boolean;
    }> = [
      { label: "Floor", icon: FloorMapIcon, next: "floor" },
      { label: "Menu", icon: LayoutGrid, next: null, menu: true },
      { label: "Ticket", icon: Receipt, next: "ticket" },
      { label: "Pay", icon: Wallet, next: null, pay: true },
    ];

    return (
      <div
        className={`flex h-full min-h-0 flex-col overflow-hidden ${tillHospCanvas}`}
        data-testid="hospitality-mobile-till"
      >
        {err ? <p className="shrink-0 px-4 py-1.5 text-xs text-rose-600">{err}</p> : null}

        <div className="min-h-0 flex-1 overflow-hidden p-2.5 pb-1">
          {pane === "floor" ? (
            <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[1.35rem] bg-white p-4 shadow-[0_1px_0_rgba(15,23,42,0.04),0_12px_32px_rgba(15,23,42,0.06)] ring-1 ring-slate-900/5 dark:bg-slate-950 dark:ring-white/10">
              <div className="flex shrink-0 items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">Floor</p>
                  <p className="font-display mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Tables
                  </p>
                </div>
                <div className="mb-1 flex items-center gap-2">
                  {barLogBtn}
                  {recentBtn}
                  <p className="text-[11px] tabular-nums text-slate-400">
                    {tables.filter((t) => t.stage && t.stage !== "free").length}/{tables.length} live
                  </p>
                </div>
              </div>
              <div className="mt-3 min-h-0 flex-1 overflow-hidden">{floorBoard}</div>
            </div>
          ) : null}
          {pane === "ticket" ? (
            <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[1.35rem] bg-white shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-950 dark:ring-white/10">
              {recentBtn ? (
                <div className="flex shrink-0 items-center justify-end border-b border-slate-100 px-2.5 py-1.5 dark:border-white/10">
                  {recentBtn}
                </div>
              ) : null}
              <div className="min-h-0 flex-1 overflow-hidden">{ticket}</div>
            </div>
          ) : null}
        </div>

        <div className="shrink-0 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-1">
          <div
            className={`grid grid-cols-4 gap-1 rounded-[1.5rem] p-1.5 shadow-[0_12px_40px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/5 dark:ring-white/10 ${tillDockShell}`}
          >
            {dock.map(({ label, icon: Icon, next, pay, menu: isMenu }) => {
              const on = next != null && pane === next;
              return (
                <button
                  key={label}
                  type="button"
                  className={`relative flex flex-col items-center gap-0.5 rounded-[1.1rem] py-2.5 transition-colors cursor-pointer ${
                    on
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : pay || isMenu
                        ? "bg-[color:var(--jewel-pine)]/10 text-[color:var(--jewel-pine)]"
                        : "text-slate-500"
                  }`}
                  onClick={() => {
                    if (pay) {
                      openPay();
                      return;
                    }
                    if (isMenu) {
                      openAllMenu();
                      return;
                    }
                    playMechanicalClick();
                    if (next) setPane(next);
                  }}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                  <span className="text-[10px] font-medium tracking-wide">{label}</span>
                  {label === "Ticket" && unfiredCount > 0 ? (
                    <span className="absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-[color:var(--jewel-saffron)]" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {overlays}
      </div>
    );
  }

  return (
    <div
      className={`flex h-full min-h-0 overflow-hidden ${tillHospCanvas}`}
      data-testid="hospitality-tablet-till"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-2.5 pr-1.5">
        {err ? <p className="shrink-0 px-1 pb-1 text-xs text-rose-600">{err}</p> : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-950 dark:ring-white/10">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-2.5 py-1.5 dark:border-white/10">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Floor
            </p>
            <div className="flex items-center gap-2">
              {barLogBtn}
              {recentBtn}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden p-2.5">{floorBoard}</div>
        </div>
      </div>
      <div className="min-h-0 w-[min(420px,42%)] shrink-0 overflow-hidden border-l border-slate-200/80 bg-white dark:border-white/10 dark:bg-slate-950">
        {ticket}
      </div>
      {overlays}
    </div>
  );
}
