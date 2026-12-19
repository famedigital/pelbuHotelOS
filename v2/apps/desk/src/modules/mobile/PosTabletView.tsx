import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge, Button, EmptyState } from "@hos-v2/ui";
import {
  CATEGORIES,
  formatNu,
  getCartTotals,
  useFnbStore,
} from "../../lib/fnb-store";
import { useFrontOfficeStore } from "../../lib/front-office-store";
import { printGuestCheck } from "../../lib/pos-thermal-print";
import { filterPosScanItems, resolvePosScanHit } from "../../lib/pos-scan";

/**
 * Tablet + square POS terminal (768–1023 or short 4:3 ~1024×768).
 * Menu ~70% | cart ~30%. Square opaque tiles; Fire/Settle open guest 80mm print.
 */
export function PosTabletView() {
  const reduce = useReducedMotion();
  const [roomQuery, setRoomQuery] = useState("");
  const [settleMode, setSettleMode] = useState<"none" | "room">("none");

  const tables = useFnbStore((s) => s.tables);
  const tableLabel = useFnbStore((s) => s.tableLabel);
  const selectTable = useFnbStore((s) => s.selectTable);
  const category = useFnbStore((s) => s.category);
  const setCategory = useFnbStore((s) => s.setCategory);
  const menu = useFnbStore((s) => s.menu);
  const search = useFnbStore((s) => s.search);
  const setSearch = useFnbStore((s) => s.setSearch);
  const cart = useFnbStore((s) => s.cart);
  const addToCart = useFnbStore((s) => s.addToCart);
  const bumpQty = useFnbStore((s) => s.bumpQty);
  const fireKot = useFnbStore((s) => s.fireKot);
  const settle = useFnbStore((s) => s.settle);
  const setSelectedStayId = useFnbStore((s) => s.setSelectedStayId);
  const selectedStayId = useFnbStore((s) => s.selectedStayId);
  const shift = useFnbStore((s) => s.shift);
  const openShift = useFnbStore((s) => s.openShift);
  const hydrateCatalog = useFnbStore((s) => s.hydrateCatalog);

  useEffect(() => {
    void hydrateCatalog();
  }, [hydrateCatalog]);

  const stays = useFrontOfficeStore((s) => s.stays);
  const inHouse = stays.filter((s) => s.status === "checked_in");

  const filteredMenu = useMemo(
    () => filterPosScanItems(menu, search, category),
    [menu, category, search],
  );

  const roomHits = useMemo(() => {
    const q = roomQuery.trim().toLowerCase();
    if (!q) return inHouse.slice(0, 8);
    return inHouse
      .filter(
        (s) =>
          (s.roomNumber ?? "").includes(q) ||
          s.guestName.toLowerCase().includes(q),
      )
      .slice(0, 10);
  }, [inHouse, roomQuery]);

  const totals = getCartTotals(cart);
  const cartLine = (menuItemId: string) =>
    cart.find((c) => c.menuItemId === menuItemId && !c.note);
  const lineCount = cart.reduce((n, c) => n + c.qty, 0);
  const shiftOpen = shift?.status === "open";
  const selectedStay =
    inHouse.find((s) => s.id === selectedStayId) ?? null;

  const snapCheck = () => ({
    tableLabel,
    roomNumber: selectedStay?.roomNumber ?? null,
    guestName: selectedStay?.guestName ?? null,
    lines: cart.map((l) => ({
      name: l.name,
      qty: l.qty,
      netUnit: l.netUnit,
    })),
    ...getCartTotals(cart),
  });

  type CheckSnap = ReturnType<typeof snapCheck>;

  const printOpenCheck = (snap: CheckSnap) => {
    try {
      printGuestCheck({
        title: "Open check",
        tableLabel: snap.tableLabel,
        roomNumber: snap.roomNumber,
        guestName: snap.guestName,
        lines: snap.lines,
        net: snap.net,
        sc: snap.sc,
        bst: snap.bst,
        total: snap.total,
        statusLabel: "OPEN CHECK",
      });
    } catch (err) {
      console.error("[pos] fire print", err);
      toast.error("Print dialog failed — order still fired");
    }
  };

  const printSettled = (snap: CheckSnap, billNo: string, tender: string) => {
    try {
      printGuestCheck({
        title: "Guest check",
        billNo,
        tableLabel: snap.tableLabel,
        roomNumber: snap.roomNumber,
        guestName: snap.guestName,
        lines: snap.lines,
        net: snap.net,
        sc: snap.sc,
        bst: snap.bst,
        total: snap.total,
        tender,
        paid: snap.total,
        changeGiven: 0,
        statusLabel: "SETTLED",
      });
    } catch (err) {
      console.error("[pos] settle print", err);
      toast.error("Print dialog failed — bill still settled");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 overflow-hidden p-1.5 sm:p-2">
      {/* Thin status row */}
      <div className="flex shrink-0 items-center gap-2">
        <strong className="text-[15px] font-black text-[var(--hos-ink)]">
          POS
        </strong>
        <span className="text-[13px] font-semibold text-[var(--hos-ink-2)]">
          {tableLabel} · {lineCount} · {formatNu(totals.total)}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {shiftOpen ? (
            <Badge tone="success">Shift open</Badge>
          ) : (
            <Button
              size="sm"
              className="hos-btn-ink !min-h-10"
              onClick={() => {
                void openShift(5000).then((res) => {
                  if (!res.ok) toast.error(res.error);
                  else toast.success("Shift opened");
                });
              }}
            >
              Open shift
            </Button>
          )}
          <Link
            to="/kds"
            className="text-[12px] font-bold text-[var(--hos-primary)] underline-offset-2 hover:underline"
          >
            KDS →
          </Link>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(220px,32%)] gap-1.5 sm:gap-2">
        {/* Menu — square tiles for TVS / 4:3 */}
        <section className="flex min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.blur();
                setSearch("");
              }
              if (e.key === "Enter") {
                e.preventDefault();
                const hit = resolvePosScanHit(menu, search);
                if (!hit) return;
                const res = addToCart(hit.id);
                if (res && res.ok === false) toast.error(res.error);
                else setSearch("");
              }
            }}
            placeholder="Scan barcode or SKU (Enter)"
            className="min-h-11 shrink-0 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 font-mono text-sm"
            autoComplete="off"
          />
          <div className="flex shrink-0 gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={[
                  "min-h-10 shrink-0 rounded-full px-3.5 text-[12px] font-bold sm:min-h-11 sm:px-4 sm:text-[13px]",
                  category === c.id
                    ? "bg-[#111] text-white"
                    : "border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] text-[var(--hos-ink-2)]",
                ].join(" ")}
              >
                {c.label}
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={category}
              className="hos-scrollbar-slim min-h-0 flex-1 overflow-y-auto"
              initial={reduce ? false : { opacity: 0.65 }}
              animate={{ opacity: 1 }}
            >
              {!shiftOpen ? (
                <EmptyState
                  title="Shift closed"
                  description="Open a shift to ring items."
                />
              ) : filteredMenu.length === 0 ? (
                <EmptyState title="No items" description="Pick another category." />
              ) : (
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2 md:grid-cols-4">
                  {filteredMenu.map((item) => {
                    const line = cartLine(item.id);
                    const qty = line?.qty ?? 0;
                    return (
                      <div
                        key={item.id}
                        className={[
                          "relative flex aspect-square flex-col rounded-xl border p-1.5 sm:rounded-2xl sm:p-2",
                          qty > 0
                            ? "border-[#111] bg-[#111] text-white"
                            : "border-[var(--hos-line)] bg-[var(--hos-canvas-2)] text-[var(--hos-ink)]",
                        ].join(" ")}
                      >
                        <button
                          type="button"
                          disabled={!shiftOpen}
                          className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-0.5 text-center"
                          onClick={() => addToCart(item.id)}
                        >
                          <span className="text-lg leading-none sm:text-xl">
                            {item.emoji}
                          </span>
                          <strong className="line-clamp-2 text-[11px] font-bold leading-tight sm:text-[12px]">
                            {item.name}
                          </strong>
                          <span
                            className={[
                              "font-mono text-[10px] font-bold tabular-nums sm:text-[11px]",
                              qty > 0 ? "text-white/85" : "text-[var(--hos-ink-2)]",
                            ].join(" ")}
                          >
                            {formatNu(item.netPrice)}
                          </span>
                        </button>
                        {qty > 0 ? (
                          <div className="mt-0.5 flex w-full items-center justify-center gap-1">
                            <button
                              type="button"
                              className="flex size-8 items-center justify-center rounded-full bg-white/15 text-[15px] font-bold sm:size-9 sm:text-[16px]"
                              onClick={() => line && bumpQty(line.key, -1)}
                            >
                              −
                            </button>
                            <span className="w-5 text-center font-mono text-[12px] font-black sm:w-6 sm:text-[13px]">
                              {qty}
                            </span>
                            <button
                              type="button"
                              className="flex size-8 items-center justify-center rounded-full bg-white text-[15px] font-bold text-[#111] sm:size-9 sm:text-[16px]"
                              onClick={() => addToCart(item.id)}
                            >
                              +
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </section>

        {/* Cart rail */}
        <aside className="flex min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2">
          <div className="-mx-0.5 flex shrink-0 gap-1.5 overflow-x-auto px-0.5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tables.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTable(t.label)}
                className={[
                  "min-h-10 shrink-0 rounded-xl px-3 text-[13px] font-bold",
                  tableLabel === t.label
                    ? "bg-[#111] text-white"
                    : "border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] text-[var(--hos-ink)]",
                ].join(" ")}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="hos-scrollbar-slim min-h-0 flex-1 space-y-1.5 overflow-y-auto">
            {cart.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[var(--hos-ink-2)]">
                Tap menu to add
              </p>
            ) : (
              cart.map((line) => (
                <div
                  key={line.key}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] px-2 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-bold text-[var(--hos-ink)]">
                      {line.name}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--hos-ink-2)]">
                      {formatNu(line.netUnit)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="size-9 rounded-full bg-white text-[15px] font-bold text-[var(--hos-ink)]"
                    onClick={() => bumpQty(line.key, -1)}
                  >
                    −
                  </button>
                  <span className="w-5 text-center font-mono text-[12px] font-black">
                    {line.qty}
                  </span>
                  <button
                    type="button"
                    className="size-9 rounded-full bg-[#111] text-[15px] font-bold text-white"
                    onClick={() => bumpQty(line.key, 1)}
                  >
                    +
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="shrink-0 space-y-2 border-t border-[var(--hos-line)] pt-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[12px] font-semibold text-[var(--hos-ink-2)]">
                Total
              </span>
              <strong className="font-mono text-[16px] font-black tabular-nums text-[var(--hos-ink)]">
                {formatNu(totals.total)}
              </strong>
            </div>

            {settleMode === "room" ? (
              <div className="space-y-1.5 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] p-2">
                <input
                  value={roomQuery}
                  onChange={(e) => setRoomQuery(e.target.value)}
                  placeholder="Rm # or guest"
                  className="min-h-10 w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 text-[13px] font-semibold outline-none"
                />
                <div className="flex flex-wrap gap-1">
                  {roomHits.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedStayId(s.id)}
                      className={[
                        "min-h-9 rounded-full px-2.5 text-[11px] font-bold",
                        selectedStayId === s.id
                          ? "bg-[var(--hos-primary)] text-white"
                          : "bg-[var(--hos-cell)] text-[var(--hos-ink)]",
                      ].join(" ")}
                    >
                      Rm {s.roomNumber}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="!min-h-10"
                    onClick={() => setSettleMode("none")}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    className="hos-btn-ink !min-h-10"
                    disabled={!selectedStayId || cart.length === 0 || !shiftOpen}
                    onClick={() => {
                      const snap = snapCheck();
                      void settle("room_charge").then((res) => {
                        if (!res.ok) toast.error(res.error);
                        else {
                          toast.success("Room charged", {
                            description: res.billNo,
                          });
                          printSettled(snap, res.billNo, "room_charge");
                          setSettleMode("none");
                        }
                      });
                    }}
                  >
                    Post
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-3 gap-1.5">
              <Button
                className="hos-btn-ink !min-h-14 !rounded-xl text-[12px] font-bold sm:text-[13px]"
                disabled={cart.length === 0 || !shiftOpen}
                onClick={() => {
                  const snap = snapCheck();
                  void fireKot().then((res) => {
                    if (!res.ok) toast.error(res.error);
                    else {
                      toast.success("KOT fired", {
                        description: res.kotIds.join(", "),
                      });
                      printOpenCheck(snap);
                    }
                  });
                }}
              >
                Fire
              </Button>
              <Button
                className="hos-btn-ink !min-h-14 !rounded-xl text-[12px] font-bold sm:text-[13px]"
                disabled={cart.length === 0 || !shiftOpen}
                onClick={() => {
                  const snap = snapCheck();
                  void settle("cash", { cashGiven: snap.total }).then((res) => {
                    if (!res.ok) toast.error(res.error);
                    else {
                      toast.success("Settled", { description: res.billNo });
                      printSettled(snap, res.billNo, "cash");
                    }
                  });
                }}
              >
                Settle
              </Button>
              <Button
                variant="secondary"
                className="!min-h-14 !rounded-xl border border-[var(--hos-line)] text-[11px] font-bold sm:text-[12px]"
                disabled={cart.length === 0 || !shiftOpen}
                onClick={() => setSettleMode("room")}
              >
                Room
              </Button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
