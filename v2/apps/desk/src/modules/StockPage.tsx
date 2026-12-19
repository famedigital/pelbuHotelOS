import { Package, Plus, Minus } from "lucide-react";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  EmptyState,
  GlassPanel,
  KpiCard,
  MorphTabs,
  ModuleFrame,
  StatusLegend,
} from "@hos-v2/ui";
import { formatNu } from "../lib/front-office-store";
import {
  barStockHint,
  catalogLedgerTotals,
  lowStockSkus,
  skuLedgerRollup,
  useInventoryStore,
  type StockSku,
} from "../lib/inventory-store";
import { hydrateInventoryFromApi, persistInventoryMove } from "../lib/inventory-remote";
import { runCommandRaw, sessionPropertyId } from "../lib/api";

type CatFilter = "all" | StockSku["category"];

function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const r = Math.round(n * 1000) / 1000;
  return Number.isInteger(r) ? String(r) : String(r);
}

export function StockPage() {
  const [, start] = useTransition();
  const skus = useInventoryStore((s) => s.skus);
  const movements = useInventoryStore((s) => s.movements);
  const adjustStock = useInventoryStore((s) => s.adjustStock);

  const [cat, setCat] = useState<CatFilter>("all");
  const [stockQuery, setStockQuery] = useState("");
  const [adjustSkuId, setAdjustSkuId] = useState(skus[0]?.id ?? "");
  const [adjustDelta, setAdjustDelta] = useState("-1");
  const [adjustReason, setAdjustReason] = useState<"waste" | "count" | "adjust">(
    "waste",
  );
  const [adjustNote, setAdjustNote] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [skuCode, setSkuCode] = useState("");
  const [skuName, setSkuName] = useState("");
  const [skuCategory, setSkuCategory] = useState("kitchen");
  const [skuUom, setSkuUom] = useState("ea");

  useEffect(() => {
    void hydrateInventoryFromApi().then((res) => {
      if (!res.ok) setLoadError(res.error);
      else setLoadError(null);
    });
  }, []);

  const low = useMemo(() => lowStockSkus(skus), [skus]);
  const filtered = useMemo(() => {
    const needle = stockQuery.trim().toLowerCase();
    return skus.filter((s) => {
      if (cat !== "all" && s.category !== cat) return false;
      if (!needle) return true;
      return (
        s.name.toLowerCase().includes(needle) ||
        s.code.toLowerCase().includes(needle)
      );
    });
  }, [skus, cat, stockQuery]);
  const totals = useMemo(
    () => catalogLedgerTotals(filtered, movements),
    [filtered, movements],
  );

  return (
    <ModuleFrame
      title="Stock lots"
      description="Gokora-style lots · opening · reduced · on hand · count / journal"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/stock/add"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs font-semibold text-[var(--hos-primary)]"
          >
            Add items
          </Link>
          <Link
            to="/stock/new-spirit"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs font-semibold text-[var(--hos-primary)]"
          >
            New spirit
          </Link>
          <StatusLegend
            dense
            items={[
              { id: "ok", label: "OK", swatch: "var(--hos-emerald)" },
              { id: "low", label: "Low", swatch: "var(--hos-brass)" },
              { id: "out", label: "Out", swatch: "var(--hos-ruby)" },
            ]}
          />
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Package className="size-5 text-[var(--hos-primary)]" aria-hidden />
              <h1 className="m-0 text-2xl font-bold tracking-tight text-[var(--hos-ink)]">
                Stock lots
              </h1>
              <Badge tone="teal">F&B · HK</Badge>
            </div>
            <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
              Postgres SKU ledger · opening · movements · live on hand
            </p>
          </div>
          <Link
            to="/purchases"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs font-semibold text-[var(--hos-primary)]"
          >
            Purchase / GRN entry →
          </Link>
        </div>

        {loadError ? (
          <p className="m-0 text-xs text-[var(--hos-danger)]">{loadError}</p>
        ) : null}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard
            label="Total opening"
            value={fmtQty(totals.opening)}
            delta="Baseline"
          />
          <KpiCard
            label="Reduced"
            value={fmtQty(totals.reduced)}
            delta="Sales · waste · out"
          />
          <KpiCard
            label="On hand"
            value={fmtQty(totals.onHand)}
            delta="Live shelf"
          />
          <KpiCard label="Low stock" value={low.length} delta="At/below reorder" />
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <MorphTabs
            glowId="stockCatGlow"
            value={cat}
            onChange={setCat}
            items={[
              { id: "all", label: "All" },
              { id: "kitchen", label: "Kitchen" },
              { id: "bar", label: "Bar" },
              { id: "housekeeping", label: "HK" },
              { id: "other", label: "Other" },
            ]}
          />
          <input
            type="search"
            value={stockQuery}
            onChange={(e) => setStockQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.blur();
                setStockQuery("");
              }
            }}
            placeholder="Search SKU or item…"
            className="min-w-[220px] flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 py-2 text-sm font-medium outline-none focus:border-[var(--hos-primary)]"
          />
        </div>

        <GlassPanel className="min-h-0 flex-1 overflow-auto p-0">
          {filtered.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No SKUs" description="Change category filter." />
            </div>
          ) : (
            <table
              className="w-full min-w-[720px] text-left text-xs"
              data-testid="stock-full-table"
            >
              <thead className="sticky top-0 z-10 bg-[var(--hos-cell)]">
                <tr className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                  <th className="px-3 py-2.5">SKU</th>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5">UOM</th>
                  <th className="px-3 py-2.5 text-right">Opening</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Reduced</th>
                  <th className="px-3 py-2.5 text-right">On hand</th>
                  <th className="px-3 py-2.5 text-right">Reorder</th>
                  <th className="px-3 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hos-line)]">
                {filtered.map((s) => {
                  const roll = skuLedgerRollup(s, movements);
                  const lowHit = s.onHand <= s.reorderAt;
                  return (
                    <tr key={s.id} className="hover:bg-[rgba(17,17,17,0.03)]">
                      <td className="px-3 py-2.5 font-mono text-[11px]">{s.code}</td>
                      <td className="px-3 py-2.5">
                        <strong className="text-[var(--hos-ink)]">{s.name}</strong>
                        <div className="text-[10px] capitalize text-[var(--hos-ink-3)]">
                          {s.category}
                          {s.barKind ? ` · ${s.barKind}` : ""}
                          {s.barKind ? ` · ${barStockHint(s)}` : ` · ${s.uom}`}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] uppercase text-[var(--hos-ink-2)]">
                        {s.uom}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {fmtQty(roll.opening)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--hos-emerald)]">
                        {roll.received > 0 ? `+${fmtQty(roll.received)}` : "0"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--hos-ruby)]">
                        {roll.reduced > 0 ? `−${fmtQty(roll.reduced)}` : "0"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-sm font-bold tabular-nums text-[var(--hos-ink)]">
                        {fmtQty(roll.onHand)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--hos-ink-3)]">
                        {s.reorderAt}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={lowHit ? "danger" : "success"}>
                          {lowHit ? "Reorder" : "OK"}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[var(--hos-line)] bg-[rgba(17,17,17,0.03)] text-[11px] font-bold">
                  <td className="px-3 py-2.5" colSpan={3}>
                    Totals ({filtered.length} SKUs)
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {fmtQty(totals.opening)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {totals.received > 0 ? `+${fmtQty(totals.received)}` : "0"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--hos-ruby)]">
                    {totals.reduced > 0 ? `−${fmtQty(totals.reduced)}` : "0"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {fmtQty(totals.onHand)}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          )}
        </GlassPanel>

        <GlassPanel className="flex flex-col gap-2 p-3.5">
          <strong className="text-sm text-[var(--hos-ink)]">New SKU</strong>
          <div className="grid gap-2 sm:grid-cols-4">
            <input value={skuCode} onChange={(e) => setSkuCode(e.target.value)} placeholder="Code" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 font-mono text-xs" />
            <input value={skuName} onChange={(e) => setSkuName(e.target.value)} placeholder="Name" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
            <select value={skuCategory} onChange={(e) => setSkuCategory(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs">
              <option value="kitchen">Kitchen</option>
              <option value="bar">Bar</option>
              <option value="housekeeping">Housekeeping</option>
              <option value="general">General</option>
            </select>
            <input value={skuUom} onChange={(e) => setSkuUom(e.target.value)} placeholder="UOM" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
          </div>
          <Button
            size="sm"
            onClick={() => {
              const propertyId = sessionPropertyId();
              if (!propertyId || !skuCode.trim() || !skuName.trim()) {
                toast.error("SKU code and name required");
                return;
              }
              start(() => {
                void (async () => {
                  const res = await runCommandRaw("inventory.skus.upsert", {
                    propertyId,
                    code: skuCode,
                    name: skuName,
                    category: skuCategory,
                    baseUom: skuUom || "ea",
                  });
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                  toast.success("SKU saved");
                  setSkuCode("");
                  setSkuName("");
                  const hyd = await hydrateInventoryFromApi();
                  if (!hyd.ok) setLoadError(hyd.error);
                })();
              });
            }}
          >
            Save SKU
          </Button>
        </GlassPanel>

        <div className="grid gap-3 lg:grid-cols-2">
          <GlassPanel className="flex flex-col gap-2 p-3.5">
            <strong className="text-sm text-[var(--hos-ink)]">Manual adjustment</strong>
            <label className="grid gap-1 text-[11px] font-medium">
              SKU
              <select
                value={adjustSkuId}
                onChange={(e) => setAdjustSkuId(e.target.value)}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
              >
                {skus.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-[11px] font-medium">
                Delta
                <input
                  type="number"
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
                />
              </label>
              <label className="grid gap-1 text-[11px] font-medium">
                Reason
                <select
                  value={adjustReason}
                  onChange={(e) =>
                    setAdjustReason(e.target.value as "waste" | "count" | "adjust")
                  }
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
                >
                  <option value="waste">Waste</option>
                  <option value="count">Count</option>
                  <option value="adjust">Adjust</option>
                </select>
              </label>
            </div>
            <input
              value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)}
              placeholder="Note (required)"
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setAdjustDelta((d) => String(-(Math.abs(Number(d) || 1))))
                }
              >
                <Minus className="mr-1 size-3.5" />
                Out
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setAdjustDelta((d) => String(Math.abs(Number(d) || 1)))
                }
              >
                <Plus className="mr-1 size-3.5" />
                In
              </Button>
              <Button
                size="sm"
                className="flex-1"
                onClick={() => {
                  start(() => {
                    void (async () => {
                      const delta = Number(adjustDelta) || 0;
                      const persisted = await persistInventoryMove({
                        skuId: adjustSkuId,
                        kind: adjustReason,
                        qtyDelta: delta,
                        note: adjustNote,
                      });
                      if (persisted.ok) {
                        toast.success("Stock adjusted");
                        setAdjustNote("");
                        return;
                      }
                      const res = adjustStock({
                        skuId: adjustSkuId,
                        delta,
                        reason: adjustReason,
                        note: adjustNote,
                      });
                      if (!res.ok) toast.error(persisted.error || res.error);
                      else {
                        toast.success("Stock adjusted locally", {
                          description: persisted.error,
                        });
                        setAdjustNote("");
                      }
                    })();
                  });
                }}
              >
                Post
              </Button>
            </div>
          </GlassPanel>

          <GlassPanel className="max-h-64 overflow-auto p-3.5">
            <strong className="text-sm text-[var(--hos-ink)]">Recent movements</strong>
            {movements.length === 0 ? (
              <p className="mt-2 m-0 text-[11px] text-[var(--hos-ink-3)]">
                Receive via Add items / Purchases, or post an adjustment. POS sales reduce on
                hand.
              </p>
            ) : (
              <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
                {movements.slice(0, 16).map((m) => {
                  const sku = skus.find((s) => s.id === m.skuId);
                  return (
                    <li
                      key={m.id}
                      className="rounded-lg border border-[var(--hos-line)] px-2 py-1.5 text-[11px]"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[var(--hos-ink)]">
                          {sku?.code ?? m.skuId}
                        </span>
                        <span
                          className={`font-mono tabular-nums ${
                            m.delta >= 0
                              ? "text-[var(--hos-emerald)]"
                              : "text-[var(--hos-ruby)]"
                          }`}
                        >
                          {m.delta >= 0 ? "+" : ""}
                          {m.delta}
                        </span>
                      </div>
                      <div className="text-[var(--hos-ink-3)]">
                        {m.reason}
                        {m.ref ? ` · ${m.ref}` : ""} · {m.note}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassPanel>
        </div>

        {low.length ? (
          <GlassPanel className="p-3.5">
            <strong className="text-sm text-[var(--hos-ruby)]">
              Reorder pulse · {low.length} SKU(s)
            </strong>
            <p className="m-0 mt-1 text-[11px] text-[var(--hos-ink-3)]">
              {low.map((s) => `${s.code} (${s.onHand}${s.uom})`).join(" · ")} — post a
              purchase with GRN lines (~
              {formatNu(0)} desk demo).
            </p>
          </GlassPanel>
        ) : null}
      </div>
    </ModuleFrame>
  );
}
