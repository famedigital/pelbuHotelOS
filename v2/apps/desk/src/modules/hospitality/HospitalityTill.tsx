/**
 * Exact port of C:\GitHub\POS\components\hospitality\till.tsx
 * Wired to Hotel OS v2 (useFnbStore + useFrontOfficeStore + useInventoryStore).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { DEFAULT_PEK_ML, formatMenuStockLabel } from "@hos-v2/domain";
import { guestBill } from "../../lib/hospitality/bill";
import {
  isAltOption,
  mapHospKey,
  menuSheetCols,
  preventFunctionKeys,
  stepFloorIndex,
  typingInField,
  type HospMode,
} from "../../lib/hospitality/hotkeys";
import { modifierGroupsForDish } from "../../lib/hospitality/modifiers";
import type {
  CheckLine,
  KotSlip,
  MenuRow,
  OpenCheck,
  ServiceChannel,
  TableRow,
} from "../../lib/hospitality/types";
import { useFnbStore, type PosTender } from "../../lib/fnb-store";
import { useFrontOfficeStore } from "../../lib/front-office-store";
import { useInventoryStore } from "../../lib/inventory-store";
import { readDeskProperty } from "../../lib/desk-session";
import { verifyDeskManagerPin } from "../../lib/desk-pin";
import { newIdempotencyKey, runCommand, sessionPropertyId } from "../../lib/api";
import { polePost } from "../../lib/hospitality/pole";
import { printGuestCheck } from "../../lib/pos-thermal-print";
import { KotSlipPrinter } from "./KotSlipPrinter";
import { LiveFloor, floorGridCols } from "./LiveFloor";
import { TillDishGrid, flatDishList } from "./TillDishGrid";
import { TillModifierDrawer } from "./TillModifierDrawer";
import { TillTableStrip, type TableServiceAlert } from "./TillTableStrip";
import { TillTenderModal } from "./TillTenderModal";
import { TillTicket } from "./TillTicket";
import "../../styles/hospitality.css";

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function playChime() {
  try {
    const Ctx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.stop(ctx.currentTime + 0.26);
    window.setTimeout(() => void ctx.close(), 400);
  } catch {
    /* audio optional */
  }
}

function checksStorageKey() {
  const pid = sessionPropertyId() || "default";
  return `hos-hosp-checks-v1:${pid}`;
}

function loadStoredChecks(): OpenCheck[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(checksStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function HospitalityTill() {
  const fnbMenu = useFnbStore((s) => s.menu);
  const fnbTables = useFnbStore((s) => s.tables);
  const shift = useFnbStore((s) => s.shift);
  const hydrateCatalog = useFnbStore((s) => s.hydrateCatalog);
  const openShift = useFnbStore((s) => s.openShift);
  const closeShift = useFnbStore((s) => s.closeShift);
  const selectFnbTable = useFnbStore((s) => s.selectTable);
  const setFnbSaleKind = useFnbStore((s) => s.setSaleKind);
  const setFnbStayId = useFnbStore((s) => s.setSelectedStayId);
  const clearCart = useFnbStore((s) => s.clearCart);
  const addToCart = useFnbStore((s) => s.addToCart);
  const fireFnbKot = useFnbStore((s) => s.fireKot);
  const settleFnb = useFnbStore((s) => s.settle);

  const stays = useFrontOfficeStore((s) => s.stays);
  const invSkus = useInventoryStore((s) => s.skus);
  const propertyName = readDeskProperty()?.name || "Hotel Restaurant";

  const inHouseStays = useMemo(
    () =>
      stays
        .filter((s): s is typeof s & { roomNumber: string } => s.status === "checked_in" && Boolean(s.roomNumber))
        .map((s) => ({
          id: s.id,
          roomNumber: s.roomNumber,
          guestName: s.guestName,
          mealPlan: (s as { mealPlan?: string }).mealPlan || "",
        })),
    [stays],
  );

  const tables: TableRow[] = useMemo(
    () =>
      fnbTables.map((t) => ({
        id: t.id,
        name: t.label,
        seats: t.seats,
        status: t.status,
      })),
    [fnbTables],
  );

  const [customDishes, setCustomDishes] = useState<MenuRow[]>([]);

  const menu: MenuRow[] = useMemo(() => {
    const mapped: MenuRow[] = fnbMenu.map((item) => {
      let stockLabel: string | undefined;
      if (item.inventorySkuId) {
        const sku = invSkus.find((s) => s.id === item.inventorySkuId);
        if (sku) {
          stockLabel = item.sellSize
            ? formatMenuStockLabel({
                qtyOnHand: sku.onHand,
                sellSize: item.sellSize,
                pourMl: item.pourMl ?? sku.standardPourMl ?? DEFAULT_PEK_ML,
                bottleSizeMl: item.bottleSizeMl ?? sku.bottleSizeMl,
              })
            : `${sku.onHand} ${sku.uom}`;
        }
      }
      const catLabel =
        item.category === "bar"
          ? "Bar"
          : item.category === "cafe"
            ? "Cafe"
            : item.category === "room_service"
              ? "Room Service"
              : item.category === "banquet"
                ? "Banquet"
                : "Restaurant";
      return {
        id: item.id,
        name: item.name,
        nameDz: "",
        priceNu: item.netPrice,
        category: catLabel,
        available: true,
        sellOnline: false,
        station: item.station === "bar" ? "bar" : "kitchen",
        imageUrl: "",
        stockLabel,
        barcode: item.barcode,
      };
    });
    return [...mapped, ...customDishes];
  }, [fnbMenu, invSkus, customDishes]);

  useEffect(() => {
    void hydrateCatalog().then((res) => {
      if (res && res.ok === false) {
        toast.message("POS menu fallback", {
          description: res.error || "Could not load live catalog — showing local seed",
        });
      }
    });
  }, [hydrateCatalog]);

  const [checks, setChecks] = useState<OpenCheck[]>(() => loadStoredChecks());
  const [liveTables, setLiveTables] = useState<TableRow[]>([]);
  const [emvStatic, setEmvStatic] = useState<string>(() => {
    try {
      return localStorage.getItem("hos-emv-static") || "";
    } catch {
      return "";
    }
  });
  const [checkId, setCheckId] = useState<string | null>(null);
  const [floorSelected, setFloorSelected] = useState<string | null>(null);
  const [tenderOpen, setTenderOpen] = useState(false);
  const [tenderMop, setTenderMop] = useState<"cash" | "qr" | "credit">("cash");
  const [note, setNote] = useState("");
  const [journal, setJournal] = useState("");
  const [roomNo, setRoomNo] = useState("");
  const [selectedStayId, setSelectedStayId] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [guestsPresent, setGuestsPresent] = useState(true);
  const [slips, setSlips] = useState<KotSlip[]>([]);
  const [dishQuery, setDishQuery] = useState("");
  const [menuCategory, setMenuCategory] = useState("All");
  const [lineId, setLineId] = useState<string | null>(null);
  const [menuFocus, setMenuFocus] = useState(0);
  const [railOpen, setRailOpen] = useState(false);
  const [railFocus, setRailFocus] = useState(0);
  const [modDish, setModDish] = useState<MenuRow | null>(null);
  const [addDishOpen, setAddDishOpen] = useState(false);
  const [addDishName, setAddDishName] = useState("");
  const [addDishNu, setAddDishNu] = useState("");
  const [serviceAlerts, setServiceAlerts] = useState<TableServiceAlert[]>([]);
  const [transferOpen, setTransferOpen] = useState(false);
  const alertKeyRef = useRef("");

  const pushCheckRemote = (target: OpenCheck) => {
    const pid = sessionPropertyId();
    if (!pid) return;
    void runCommand("pos.checks.upsert", {
      id: target.id,
      propertyId: pid,
      tableId: target.tableId,
      tableName: target.tableName,
      channel: target.channel,
      status: "open",
      covers: target.covers,
      servicePct: target.servicePct,
      deliveryNu: target.deliveryNu,
      deliveryOnBill: target.deliveryOnBill,
      guestPhone: target.guestPhone,
      createdAt: target.createdAt,
      lines: target.lines,
    });
  };

  // Persist open checks across page reloads
  useEffect(() => {
    try {
      localStorage.setItem(checksStorageKey(), JSON.stringify(checks));
    } catch {
      /* ignore quota */
    }
  }, [checks]);

  // Live 3s poll for table status & guest service alerts
  useEffect(() => {
    const propertyId = sessionPropertyId();
    if (!propertyId) return;
    let alive = true;
    const poll = () => {
      if (document.visibilityState === "hidden") return;
      void runCommand<{ tables: Array<{ id: string; label: string; seats: number; status: string }> }>(
        "dining.listTables",
        { propertyId },
      ).then((res) => {
        if (!alive || !res.ok || !Array.isArray(res.data?.tables)) return;
        const next: TableRow[] = res.data.tables.map((t) => ({
          id: t.id,
          name: t.label,
          seats: Number(t.seats) || 2,
          status: t.status || "free",
        }));
        setLiveTables(next);
        const alerts: TableServiceAlert[] = [];
        for (const t of next) {
          if (t.status === "water") alerts.push({ tableId: t.id, kind: "water" });
          else if (t.status === "waiter") alerts.push({ tableId: t.id, kind: "waiter" });
          else if (t.status === "billed") alerts.push({ tableId: t.id, kind: "bill" });
        }
        setServiceAlerts(alerts);
        const key = alerts.map((a) => `${a.tableId}:${a.kind}`).join("|");
        if (key && key !== alertKeyRef.current) playChime();
        alertKeyRef.current = key;
      });
      void runCommand<{ checks: OpenCheck[] }>("pos.checks.list", { propertyId }).then((res) => {
        if (!alive || !res.ok || !Array.isArray(res.data?.checks)) return;
        if (res.data.checks.length > 0) {
          setChecks((cur) => {
            const byId = new Map<string, OpenCheck>();
            for (const c of cur) byId.set(c.id, c);
            for (const c of res.data.checks) byId.set(c.id, c);
            return [...byId.values()];
          });
        }
      });
    };
    poll();
    const timer = window.setInterval(poll, 3_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  // Load EMV static QR if saved on property settings
  useEffect(() => {
    const prop = readDeskProperty() as (Record<string, unknown> | null);
    const maybeEmv = typeof prop?.emvStatic === "string" ? prop.emvStatic : "";
    if (maybeEmv) setEmvStatic(maybeEmv);
  }, []);

  const dishSearchRef = useRef<HTMLInputElement>(null);
  const ticketRef = useRef<HTMLElement>(null);
  const addDishNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!floorSelected && tables.length > 0) setFloorSelected(tables[0].id);
  }, [tables, floorSelected]);

  const shiftOpen = shift?.status === "open";
  const check = checks.find((row) => row.id === checkId) ?? null;
  const pending = check?.lines.filter((line) => line.lineStatus === "pending") ?? [];

  const bill = useMemo(() => {
    if (!check) return null;
    const foodNu = check.lines
      .filter((l) => l.lineStatus === "approved")
      .reduce((sum, l) => sum + l.qty * l.priceNu, 0);
    return guestBill({
      foodNu,
      servicePct: check.servicePct,
      serviceOn: check.servicePct > 0,
      channel: check.channel,
      serviceOnTakeaway: false,
      serviceOnDelivery: false,
      deliveryFeeNu: check.deliveryNu,
      deliveryOnBill: check.deliveryOnBill,
      packageNu: 0,
    });
  }, [check]);

  const dueNu = bill?.dueNu ?? 0;

  const flatMenu = useMemo(
    () => flatDishList(menu, dishQuery, menuCategory),
    [menu, dishQuery, menuCategory],
  );

  const channelExtras = useMemo(
    () => [
      { id: "channel-walkin", label: "Walk-in", hint: "Counter dine-in", channel: "dine-in" as ServiceChannel },
      { id: "channel-takeaway", label: "Takeaway", hint: "Pack and go", channel: "takeaway" as ServiceChannel },
      { id: "channel-delivery", label: "Delivery", hint: "City drop", channel: "delivery" as ServiceChannel },
    ],
    [],
  );

  const effectiveMode: HospMode = addDishOpen
    ? "addDish"
    : tenderOpen
      ? "tender"
      : railOpen
        ? "rail"
        : check && pending.length
          ? "review"
          : check
            ? "check"
            : "floor";

  function syncStoreCartFromCheck(target: OpenCheck) {
    clearCart();
    selectFnbTable(target.tableName || "Counter");
    setFnbSaleKind(
      target.channel === "dine-in" && target.tableId ? "table" : "counter",
    );
    for (const line of target.lines) {
      if (line.lineStatus !== "approved") continue;
      for (let i = 0; i < line.qty; i += 1) {
        addToCart(line.menuItemId);
      }
    }
  }

  function start(channel: ServiceChannel, tableId?: string) {
    const tbl = tableId ? effectiveTables.find((t) => t.id === tableId) : undefined;
    const newId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const next: OpenCheck = {
      id: newId,
      tableId: tbl?.id ?? null,
      tableName: tbl?.name ?? "",
      channel,
      status: "open",
      covers: tbl?.seats ?? 1,
      servicePct: 10,
      deliveryNu: 0,
      deliveryOnBill: channel === "delivery",
      guestPhone: "",
      createdAt: new Date().toISOString(),
      pendingCount: 0,
      lines: [],
    };
    setChecks((cur) => [...cur, next]);
    pushCheckRemote(next);
    setCheckId(newId);
    setLineId(null);
    setNote("");
    setTenderOpen(false);
    setRailOpen(false);
    if (tbl) setFloorSelected(tbl.id);
  }

  function openTable(tableId: string) {
    setRailOpen(false);
    const existing = checks.find((row) => row.tableId === tableId);
    if (existing) {
      setCheckId(existing.id);
      setLineId(null);
      setNote("");
      setTenderOpen(false);
      setFloorSelected(tableId);
      return;
    }
    start("dine-in", tableId);
  }

  function holdToFloor() {
    setTenderOpen(false);
    setRailOpen(false);
    setAddDishOpen(false);
    setModDish(null);
    setCheckId(null);
    setNote("");
  }

  function focusDishSearch() {
    window.setTimeout(() => dishSearchRef.current?.focus(), 0);
  }

  function add(menuItemId: string, opts?: { note?: string; priceNu?: number }) {
    if (!check) {
      setNote("Open a check first");
      return;
    }
    if (!shiftOpen) {
      setNote("Open shift first");
      toast.error("Open shift first");
      return;
    }
    const dish = menu.find((row) => row.id === menuItemId);
    if (!dish) return;
    const noteText = String(opts?.note || "").trim();
    const priceNu = opts?.priceNu ?? dish.priceNu;
    const checkKey = check.id;

    setChecks((cur) =>
      cur.map((row) => {
        if (row.id !== checkKey) return row;
        const hit = row.lines.find(
          (line) =>
            line.menuItemId === menuItemId &&
            line.lineStatus === "approved" &&
            line.note === noteText &&
            Math.abs(line.priceNu - priceNu) < 0.005,
        );
        if (hit) {
          return {
            ...row,
            lines: row.lines.map((line) => (line.id === hit.id ? { ...line, qty: line.qty + 1 } : line)),
          };
        }
        const nextLine: CheckLine = {
          id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          menuItemId: dish.id,
          name: dish.name,
          qty: 1,
          priceNu,
          note: noteText,
          station: dish.station,
          lineStatus: "approved",
          firedQty: 0,
          deliveredQty: 0,
        };
        setLineId(nextLine.id);
        return { ...row, lines: [...row.lines, nextLine] };
      }),
    );
    setNote("");
  }

  function pickDish(dish: MenuRow) {
    if (!check) return;
    if (!shiftOpen) {
      setNote("Open shift first");
      toast.error("Open shift first");
      return;
    }
    const groups = modifierGroupsForDish({ name: dish.name, category: dish.category });
    if (groups.length > 0) {
      setModDish(dish);
      return;
    }
    add(dish.id);
  }

  function bumpQty(delta: number) {
    if (!check || !lineId) return;
    const checkKey = check.id;
    setChecks((cur) =>
      cur.map((row) => {
        if (row.id !== checkKey) return row;
        const nextLines = row.lines
          .map((line) => {
            if (line.id !== lineId) return line;
            return { ...line, qty: Math.max(0, line.qty + delta) };
          })
          .filter((line) => line.qty > 0);
        return { ...row, lines: nextLines };
      }),
    );
  }

  function review(decision: "approve" | "reject") {
    if (!check) return;
    const checkKey = check.id;
    setChecks((cur) =>
      cur.map((row) => {
        if (row.id !== checkKey) return row;
        const lines = row.lines.map((line) => {
          if (line.lineStatus !== "pending") return line;
          return {
            ...line,
            lineStatus: decision === "approve" ? ("approved" as const) : ("rejected" as const),
          };
        });
        return { ...row, pendingCount: 0, lines };
      }),
    );
    if (decision === "approve") {
      playChime();
      fire();
    }
  }

  function fire() {
    if (!check) {
      setNote("Open a check first");
      return;
    }
    const unfired = check.lines.filter((l) => l.lineStatus === "approved" && l.qty > l.firedQty);
    if (!unfired.length) {
      setNote("Nothing new to fire.");
      return;
    }
    syncStoreCartFromCheck(check);
    const byStation = new Map<"kitchen" | "bar", CheckLine[]>();
    for (const l of unfired) {
      const list = byStation.get(l.station) ?? [];
      list.push(l);
      byStation.set(l.station, list);
    }
    const nextSlips: KotSlip[] = [];
    for (const [station, lines] of byStation.entries()) {
      nextSlips.push({
        kind: station === "bar" ? "BOT" : "KOT",
        tableName: check.tableName || check.channel,
        station,
        items: lines
          .map((l) => `${l.qty - l.firedQty}x ${l.name}${l.note ? ` (${l.note})` : ""}`)
          .join(", "),
      });
    }
    setChecks((cur) =>
      cur.map((row) =>
        row.id === check.id
          ? {
              ...row,
              lines: row.lines.map((l) =>
                l.lineStatus === "approved" ? { ...l, firedQty: l.qty } : l,
              ),
            }
          : row,
      ),
    );
    setSlips(nextSlips);
    setNote(`Fired ${nextSlips.map((s) => s.kind).join(" + ")}`);
    void fireFnbKot().then((res) => {
      if (!res.ok) {
        toast.message("Slip ready locally", { description: res.error });
      } else {
        toast.success(`KOT fired · ${res.kotIds.length} station(s)`);
      }
    });
  }

  function deliver() {
    if (!check) return;
    setChecks((cur) =>
      cur.map((row) =>
        row.id === check.id
          ? {
              ...row,
              lines: row.lines.map((l) =>
                l.lineStatus === "approved" && l.firedQty > 0 ? { ...l, deliveredQty: l.firedQty } : l,
              ),
            }
          : row,
      ),
    );
    setNote("Marked delivered");
    toast.success("Order marked delivered");
  }

  function tender(mop: "cash" | "qr" | "credit", override?: boolean) {
    if (!check || dueNu <= 0) return;
    if (override && !verifyDeskManagerPin(pin)) {
      toast.error("Invalid Manager PIN");
      return;
    }
    if (mop === "credit" && !selectedStayId && !roomNo.trim()) {
      toast.error("Select an in-house room to post folio charge");
      return;
    }
    const fnbTender: PosTender = mop === "qr" ? "rma_qr" : mop === "credit" ? "room_charge" : "cash";
    syncStoreCartFromCheck(check);
    setFnbStayId(mop === "credit" ? selectedStayId : null);

    void settleFnb(fnbTender).then((res) => {
      if (!res.ok) {
        toast.error(res.error || "Could not settle check");
        setNote(res.error || "Could not settle check");
        return;
      }
      polePost({
        shop: propertyName,
        lines: [],
        total: dueNu,
        gst: bill?.gstNu ?? 0,
        qr: "",
        thanks: true,
      });
      toast.success(`Settled · Nu ${money(dueNu)} (${mop.toUpperCase()})`);
      const pid = sessionPropertyId();
      if (pid) {
        void runCommand("pos.checks.close", { id: check.id, propertyId: pid, status: "settled" });
      }
      setChecks((cur) => cur.filter((row) => row.id !== check.id));
      setCheckId(null);
      setTenderOpen(false);
      setPin("");
      setJournal("");
      setRoomNo("");
      setSelectedStayId(null);
      setNote(`Settled Nu ${money(dueNu)}`);
    });
  }

  // Capture-phase Restaurant Command keyboard engine
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      preventFunctionKeys(e);
      if (e.key === "F8" && check) {
        e.preventDefault();
        printPreBill();
        return;
      }
      if (isAltOption(e, "l")) {
        e.preventDefault();
        if (check) focusDishSearch();
        else {
          setRailOpen(true);
          setRailFocus(0);
        }
        return;
      }
      if (isAltOption(e, "h")) {
        e.preventDefault();
        if (floorSelected) openTable(floorSelected);
        return;
      }
      if (isAltOption(e, "m")) {
        e.preventDefault();
        setAddDishOpen(true);
        window.setTimeout(() => addDishNameRef.current?.focus(), 0);
        return;
      }
      if (isAltOption(e, "s")) {
        e.preventDefault();
        fire();
        return;
      }

      const action = mapHospKey(e, effectiveMode, {
        deliveryEnabled: true,
        inField: typingInField(e.target),
        floorCols: floorGridCols(),
      });
      if (!action) return;

      switch (action.type) {
        case "escape":
          if (modDish) setModDish(null);
          else if (addDishOpen) setAddDishOpen(false);
          else if (tenderOpen) setTenderOpen(false);
          else if (railOpen) setRailOpen(false);
          else if (slips.length) setSlips([]);
          else holdToFloor();
          break;
        case "openFind":
          focusDishSearch();
          break;
        case "fire":
          fire();
          break;
        case "deliver":
          deliver();
          break;
        case "tender":
          if (check && dueNu > 0) {
            setTenderMop("cash");
            setTenderOpen(true);
          }
          break;
        case "qty":
          bumpQty(action.delta);
          break;
        case "approve":
          if (pending.length) review("approve");
          break;
        case "reject":
          if (pending.length) review("reject");
          break;
        case "confirmTender":
          if (tenderOpen) tender(tenderMop, Boolean(pin.trim()));
          break;
        case "walkIn":
          start("dine-in");
          break;
        case "takeaway":
          start("takeaway");
          break;
        case "delivery":
          start("delivery");
          break;
        case "jumpTable": {
          const target = tables[action.index];
          if (target) openTable(target.id);
          break;
        }
        case "move": {
          if (effectiveMode === "floor") {
            const idx = Math.max(0, tables.findIndex((t) => t.id === floorSelected));
            const nextIdx = stepFloorIndex(idx, tables.length, floorGridCols(), action.dx, action.dy);
            if (tables[nextIdx]) setFloorSelected(tables[nextIdx].id);
          } else if (effectiveMode === "check" || effectiveMode === "review") {
            setMenuFocus((cur) => stepFloorIndex(cur, flatMenu.length, menuSheetCols(), action.dx, action.dy));
          } else if (effectiveMode === "rail") {
            const total = tables.length + channelExtras.length;
            setRailFocus((cur) => stepFloorIndex(cur, total, 1, action.dx, action.dy));
          }
          break;
        }
        case "openSelected": {
          if (effectiveMode === "floor" && floorSelected) openTable(floorSelected);
          else if ((effectiveMode === "check" || effectiveMode === "review") && flatMenu[menuFocus]) {
            pickDish(flatMenu[menuFocus]);
          } else if (effectiveMode === "rail") {
            if (railFocus < tables.length) openTable(tables[railFocus].id);
            else {
              const ch = channelExtras[railFocus - tables.length];
              if (ch) start(ch.channel);
            }
          }
          break;
        }
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  const effectiveTables: TableRow[] = liveTables.length > 0 ? liveTables : tables;

  // Broadcast live cart to Customer Pole Display (/pos/display)
  useEffect(() => {
    if (!check) return;
    polePost({
      shop: propertyName,
      lines: check.lines
        .filter((l) => l.lineStatus === "approved")
        .map((l) => ({ name: l.name, qty: l.qty, rate: l.priceNu })),
      total: dueNu,
      gst: bill?.gstNu ?? 0,
      qr: "",
    });
  }, [check, dueNu, bill?.gstNu, propertyName]);

  const confirmWa = useMemo(() => {
    const raw = (check?.guestPhone || "").replace(/[^\d]/g, "");
    if (!raw || !check) return null;
    const phone = raw.length === 8 ? `975${raw}` : raw;
    const summary = check.lines
      .filter((l) => l.lineStatus !== "rejected")
      .map((l) => `${l.qty}x ${l.name}`)
      .join(", ");
    return `https://wa.me/${phone}?text=${encodeURIComponent(
      `Order confirmed at ${propertyName}: ${summary} · Total Nu ${money(dueNu)}`,
    )}`;
  }, [check, propertyName, dueNu]);

  function printPreBill() {
    if (!check || !bill) return;
    try {
      printGuestCheck({
        propertyName,
        title: "Pre-Bill (Proforma)",
        tableLabel: check.tableName || check.channel,
        roomNumber: roomNo || null,
        guestName: null,
        lines: check.lines
          .filter((l) => l.lineStatus === "approved")
          .map((l) => ({ name: l.name, qty: l.qty, netUnit: l.priceNu })),
        net: bill.foodNu,
        sc: bill.serviceNu,
        bst: bill.gstNu,
        total: bill.dueNu,
        statusLabel: "OPEN CHECK",
      });
    } catch {
      toast.error("Could not open pre-bill print dialog");
    }
  }

  function transferCheckToTable(targetTable: TableRow) {
    if (!check) return;
    const updated: OpenCheck = {
      ...check,
      tableId: targetTable.id,
      tableName: targetTable.name,
      channel: "dine-in",
    };
    setChecks((cur) => cur.map((r) => (r.id === check.id ? updated : r)));
    pushCheckRemote(updated);
    setTransferOpen(false);
    setFloorSelected(targetTable.id);
    toast.success(`Moved check to Table ${targetTable.name}`);
  }

  const openTablesCount = checks.filter((c) => Boolean(c.tableId)).length;
  const pendingTablesCount = checks.filter((c) => c.pendingCount > 0).length;
  const showFloor = !check && !railOpen;

  return (
    <div className="hosp-scope relative flex h-screen w-screen flex-col overflow-hidden" data-testid="hosp-till">
      <KotSlipPrinter slips={slips} onDone={() => setSlips([])} />

      <TillTableStrip
        tables={effectiveTables}
        checks={checks}
        activeTableId={check?.tableId}
        deliveryEnabled
        serviceAlerts={serviceAlerts}
        onOpenTable={openTable}
        onWalkIn={() => start("dine-in")}
        onTakeaway={() => start("takeaway")}
        onDelivery={() => start("delivery")}
        onFloor={holdToFloor}
      />

      <header className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--paper)] px-3 py-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <Link to="/desk" className="hosp-btn hosp-btn-line h-10 text-xs">
            ← Desk
          </Link>
          <Link to="/kds" className="hosp-btn hosp-btn-line h-10 text-xs">
            KDS
          </Link>
          <a
            href="/pos/display"
            target="_blank"
            rel="noreferrer"
            className="hosp-btn hosp-btn-line h-10 text-xs"
          >
            Display
          </a>
          {check ? (
            <>
              <button
                type="button"
                className="hosp-btn hosp-btn-line h-10 text-xs"
                data-testid="hosp-open-menu"
                onClick={focusDishSearch}
              >
                Find · Alt+L
              </button>
              <button
                type="button"
                className="hosp-btn hosp-btn-line h-10 text-xs"
                data-testid="hosp-move-table"
                onClick={() => setTransferOpen(true)}
              >
                Move table
              </button>
              <button
                type="button"
                className="hosp-btn hosp-btn-line h-10 text-xs"
                data-testid="hosp-prebill"
                onClick={printPreBill}
              >
                Pre-bill · F8
              </button>
            </>
          ) : (
            <button
              type="button"
              className="hosp-btn hosp-btn-line h-10 text-xs"
              data-testid="hosp-channel-rail"
              onClick={() => {
                setRailOpen(true);
                setRailFocus(0);
              }}
            >
              Alt+L
            </button>
          )}
          {!shiftOpen ? (
            <button
              type="button"
              className="hosp-btn hosp-btn-saffron h-10 text-xs"
              data-testid="hosp-open-shift"
              onClick={() => {
                void openShift(5000).then((res) => {
                  if (!res.ok) toast.error(res.error || "Could not open shift");
                  else toast.success(res.offline ? "Shift open offline" : "Shift open · Float Nu 5,000");
                });
              }}
            >
              Open shift
            </button>
          ) : (
            <button
              type="button"
              className="hosp-btn hosp-btn-line h-10 text-xs"
              onClick={() => {
                void closeShift(0).then((res) => {
                  if (!res.ok) toast.error(res.error || "Could not close shift");
                  else toast.success("Shift closed");
                });
              }}
            >
              Close shift
            </button>
          )}
          <span className="hidden text-xs text-[var(--ink-mute)] sm:inline">
            {propertyName} · Open {openTablesCount} · Pending {pendingTablesCount}
          </span>
        </div>
        <p
          className={`min-w-0 max-w-md flex-1 truncate text-sm ${note ? "text-[var(--danger)]" : "text-[var(--ink-mute)]"}`}
          data-testid="hosp-note"
        >
          {note || (shiftOpen ? "Ready" : "Shift closed — open shift to ring items")}
        </p>
        <div className="bg-[var(--paper-2)] px-3 py-1.5 text-right">
          <p className="text-[10px] font-medium tracking-[0.14em] text-[var(--ink-mute)] uppercase">Due</p>
          <p
            data-testid={check ? undefined : "hosp-due"}
            className="text-2xl font-semibold leading-none tabular-nums text-[var(--pine)]"
          >
            {money(dueNu)}
          </p>
        </div>
      </header>

      {showFloor ? (
        <LiveFloor
          tables={effectiveTables}
          checks={checks}
          selectedId={floorSelected}
          activeCheckId={checkId}
          onSelect={setFloorSelected}
          onOpen={openTable}
          channelCards={channelExtras.map((ch) => ({
            id: ch.id,
            label: ch.label,
            hint: ch.hint,
            selected: false,
            onPick: () => start(ch.channel),
          }))}
        />
      ) : check ? (
        <div className="grid min-h-0 flex-1 grid-rows-[1fr] md:grid-cols-[1fr_360px] lg:grid-cols-[1fr_400px]">
          <TillDishGrid
            menu={menu}
            query={dishQuery}
            category={menuCategory}
            focusIndex={menuFocus}
            onQueryChange={setDishQuery}
            onCategoryChange={setMenuCategory}
            onFocusChange={setMenuFocus}
            onPick={pickDish}
            searchRef={dishSearchRef}
          />
          <TillTicket
            check={check}
            bill={bill}
            selectedId={lineId}
            pending={pending}
            guestsPresent={guestsPresent}
            journal={journal}
            pin={pin}
            roomNo={roomNo}
            roomCharge
            kotOn
            confirmWa={confirmWa}
            ticketRef={ticketRef}
            onSelectLine={setLineId}
            onBump={bumpQty}
            onGuestsPresent={setGuestsPresent}
            onApprove={() => review("approve")}
            onReject={() => review("reject")}
            onFire={fire}
            onDeliver={deliver}
            onTenderCash={() => {
              setTenderMop("cash");
              setTenderOpen(true);
            }}
            onTenderQr={() => {
              setTenderMop("qr");
              setTenderOpen(true);
            }}
            onJournal={setJournal}
            onPin={setPin}
            onRoomNo={setRoomNo}
            onGuestPhone={(v) => {
              setChecks((cur) => cur.map((r) => (r.id === check.id ? { ...r, guestPhone: v } : r)));
            }}
          />
        </div>
      ) : null}

      {railOpen ? (
        <div
          className="fixed inset-0 z-30 flex justify-end bg-black/40"
          data-testid="hosp-channel-rail-sheet"
          role="dialog"
          aria-label="Channel rail"
          onClick={() => setRailOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-sm flex-col border-l border-[var(--line)] bg-[var(--paper)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-[var(--line)] px-4 py-3">
              <p className="text-xs font-medium tracking-[0.14em] text-[var(--ink-mute)] uppercase">Channel</p>
              <p className="text-xl font-semibold text-[var(--pine)]">Pick table or service</p>
            </div>
            <ul className="min-h-0 flex-1 overflow-auto p-2 list-none m-0" data-testid="hosp-rail-list">
              {tables.map((table, i) => {
                const open = checks.find((row) => row.tableId === table.id);
                return (
                  <li key={table.id}>
                    <button
                      type="button"
                      data-testid={`rail-table-${table.name}`}
                      data-selected={railFocus === i ? "1" : "0"}
                      className={`flex min-h-12 w-full cursor-pointer items-center justify-between px-3 text-left ${
                        railFocus === i ? "bg-[var(--saffron)]/15 ring-1 ring-[var(--saffron)]" : ""
                      }`}
                      onClick={() => {
                        setRailFocus(i);
                        openTable(table.id);
                      }}
                    >
                      <span className="font-medium">Table {table.name}</span>
                      <span className="text-xs text-[var(--ink-mute)]">
                        {open ? `Open · ${open.pendingCount || 0} pending` : "Free"}
                      </span>
                    </button>
                  </li>
                );
              })}
              {channelExtras.map((ch, i) => {
                const idx = tables.length + i;
                return (
                  <li key={ch.id}>
                    <button
                      type="button"
                      data-testid={`rail-${ch.id}`}
                      data-selected={railFocus === idx ? "1" : "0"}
                      className={`flex min-h-12 w-full cursor-pointer items-center justify-between px-3 text-left ${
                        railFocus === idx ? "bg-[var(--saffron)]/15 ring-1 ring-[var(--saffron)]" : ""
                      }`}
                      onClick={() => {
                        setRailFocus(idx);
                        start(ch.channel);
                      }}
                    >
                      <span className="font-medium">{ch.label}</span>
                      <span className="text-xs text-[var(--ink-mute)]">{ch.hint}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="border-t border-[var(--line)] px-4 py-2 text-xs text-[var(--ink-mute)]">
              Arrows · Enter · Esc close
            </p>
          </div>
        </div>
      ) : null}

      {addDishOpen ? (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-3 sm:items-center"
          data-testid="hosp-add-dish"
          role="dialog"
          aria-label="Add dish"
        >
          <div className="w-full max-w-md border border-[var(--line)] bg-[var(--paper)] p-4 text-[var(--ink)]">
            <p className="text-xs uppercase tracking-wide text-[var(--ink-mute)]">Alt+M</p>
            <p className="text-xl font-semibold text-[var(--pine)]">Quick add dish</p>
            <label className="mt-3 grid gap-1 text-sm">
              Name
              <input
                ref={addDishNameRef}
                data-testid="hosp-add-dish-name"
                className="h-12 border border-[var(--line)] bg-[var(--canvas)] px-3 outline-none focus:border-[var(--pine)]"
                value={addDishName}
                onChange={(e) => setAddDishName(e.target.value)}
              />
            </label>
            <label className="mt-2 grid gap-1 text-sm">
              Nu
              <input
                data-testid="hosp-add-dish-nu"
                inputMode="decimal"
                className="h-12 border border-[var(--line)] bg-[var(--canvas)] px-3 tabular-nums outline-none focus:border-[var(--pine)]"
                value={addDishNu}
                onChange={(e) => setAddDishNu(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </label>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="hosp-btn hosp-btn-saffron h-12"
                onClick={() => {
                  const name = addDishName.trim();
                  const priceNu = Number(addDishNu) || 0;
                  if (!name || priceNu <= 0) return;
                  const dish: MenuRow = {
                    id: `quick-${Date.now()}`,
                    name,
                    nameDz: "",
                    priceNu,
                    category: "Restaurant",
                    available: true,
                    sellOnline: false,
                    station: "kitchen",
                    imageUrl: "",
                  };
                  setCustomDishes((cur) => [...cur, dish]);
                  setAddDishOpen(false);
                  setAddDishName("");
                  setAddDishNu("");
                  if (check) add(dish.id);
                  setNote(`Added ${dish.name}`);
                  const pid = sessionPropertyId();
                  if (pid) {
                    void runCommand("menu.upsert", {
                      propertyId: pid,
                      name,
                      category: "restaurant",
                      station: "kitchen",
                      netPrice: priceNu,
                      idempotencyKey: newIdempotencyKey(),
                    }).then((res) => {
                      if (res.ok) {
                        toast.success(`Saved "${name}" to menu`);
                        void hydrateCatalog();
                      }
                    });
                  }
                }}
              >
                Enter · Add
              </button>
              <button type="button" className="hosp-btn hosp-btn-line h-12" onClick={() => setAddDishOpen(false)}>
                Esc
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {transferOpen && check ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-3"
          role="dialog"
          aria-label="Move table"
          onClick={() => setTransferOpen(false)}
        >
          <div
            className="w-full max-w-md border border-[var(--line)] bg-[var(--paper)] p-4 text-[var(--ink)]"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--ink-mute)]">
              Transfer check
            </p>
            <h3 className="text-xl font-semibold text-[var(--pine)]">
              Move {check.tableName ? `Table ${check.tableName}` : check.channel} to:
            </h3>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {effectiveTables.map((t) => {
                const isOccupied = checks.some((c) => c.tableId === t.id && c.id !== check.id);
                const isCurrent = check.tableId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={isOccupied || isCurrent}
                    onClick={() => transferCheckToTable(t)}
                    className={`hosp-btn h-12 flex-col text-xs ${
                      isCurrent ? "hosp-btn-saffron" : "hosp-btn-line"
                    }`}
                  >
                    <span className="font-semibold">{t.name}</span>
                    <span className="text-[10px] opacity-75">
                      {isCurrent ? "Current" : isOccupied ? "Busy" : `${t.seats}p · Free`}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="hosp-btn hosp-btn-line mt-4 h-11 w-full"
              onClick={() => setTransferOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <TillModifierDrawer
        dish={modDish}
        open={Boolean(modDish)}
        onClose={() => setModDish(null)}
        onConfirm={({ note: modNote, priceNu }) => {
          if (!modDish) return;
          const id = modDish.id;
          setModDish(null);
          add(id, { note: modNote, priceNu });
        }}
      />

      <TillTenderModal
        open={tenderOpen && Boolean(check)}
        dueNu={dueNu}
        mop={tenderMop}
        journal={journal}
        pin={pin}
        roomNo={roomNo}
        selectedStayId={selectedStayId}
        inHouseStays={inHouseStays}
        roomCharge
        emvStatic={emvStatic}
        shopName={propertyName}
        lines={
          check?.lines
            .filter((l) => l.lineStatus === "approved")
            .map((l) => ({ name: l.name, qty: l.qty, rate: l.priceNu })) ?? []
        }
        gstNu={bill?.gstNu ?? 0}
        onMop={setTenderMop}
        onJournal={setJournal}
        onPin={setPin}
        onRoomNo={setRoomNo}
        onSelectStay={setSelectedStayId}
        onConfirm={(override) => tender(tenderMop, override)}
        onClose={() => setTenderOpen(false)}
      />

      <footer className="hidden border-t border-[var(--line)] bg-[var(--paper)] md:grid md:grid-cols-7">
        {(
          [
            { id: "Esc", label: "Floor", go: holdToFloor },
            {
              id: "Alt+L",
              label: check ? "Find" : "Rail",
              go: () => {
                if (check) focusDishSearch();
                else {
                  setRailOpen(true);
                  setRailFocus(0);
                }
              },
            },
            {
              id: "Alt+H",
              label: "Table",
              go: () => {
                if (floorSelected) openTable(floorSelected);
              },
            },
            {
              id: "Alt+M",
              label: "Dish",
              go: () => {
                setAddDishOpen(true);
                window.setTimeout(() => addDishNameRef.current?.focus(), 0);
              },
            },
            { id: "Alt+S", label: "KOT", go: fire },
            {
              id: "F10",
              label: "Tender",
              go: () => {
                if (check && dueNu > 0) {
                  setTenderMop("cash");
                  setTenderOpen(true);
                }
              },
            },
            { id: "F6", label: "Fire", go: fire },
          ] as const
        ).map((k) => (
          <button
            key={k.id}
            type="button"
            className={`tshong-fkey ${k.id === "F10" ? "tshong-fkey-go" : ""}`}
            onClick={k.go}
          >
            <small>{k.id}</small>
            {k.label}
          </button>
        ))}
      </footer>

      <nav className="grid grid-cols-4 border-t border-[var(--line)] bg-[var(--paper)] md:hidden">
        <button type="button" className="hosp-btn hosp-btn-line h-14" onClick={holdToFloor}>
          Floor
        </button>
        <button type="button" className="hosp-btn hosp-btn-line h-14" onClick={fire}>
          Fire
        </button>
        <button type="button" className="hosp-btn hosp-btn-line h-14" onClick={deliver}>
          Deliver
        </button>
        <button
          type="button"
          className="hosp-btn hosp-btn-saffron h-14"
          disabled={!check || dueNu <= 0}
          onClick={() => {
            setTenderMop("cash");
            setTenderOpen(true);
          }}
        >
          Pay
        </button>
      </nav>
    </div>
  );
}
