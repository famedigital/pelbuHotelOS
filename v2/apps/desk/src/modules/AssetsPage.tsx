import type { ColumnDef } from "@tanstack/react-table";
import { Download, Plus, ShieldAlert, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge, Button, DataTable, GlassPanel, ModuleFrame } from "@hos-v2/ui";
import {
  ASSET_CATEGORIES,
  assetCategoryMeta,
  calcAssetValuation,
  useAssetsStore,
  type AssetCategory,
  type AssetCondition,
  type AssetStatus,
  type DepreciationMethod,
  type FixedAsset,
} from "../lib/assets-store";
import { formatNu } from "../lib/front-office-store";
import { csv } from "./finance/finance-ui";

type AssetRow = FixedAsset & ReturnType<typeof calcAssetValuation>;

function makeBlankAsset(nextIndex: number): FixedAsset {
  return {
    id: `ast-${Date.now()}`,
    assetCode: `AST-${String(nextIndex).padStart(3, "0")}`,
    name: "",
    category: "furniture",
    location: "",
    purchaseDate: new Date().toISOString().slice(0, 10),
    costNu: 0,
    salvageNu: 0,
    depreciationMethod: "wdv",
    depreciationRatePct: 15,
    serialNo: "",
    invoiceRef: "",
    supplier: "",
    warrantyExpiry: "",
    condition: "new",
    status: "active",
    disposedDate: "",
    disposedValueNu: 0,
    notes: "",
  };
}

export function AssetsPage() {
  const assets = useAssetsStore((s) => s.assets);
  const upsertAsset = useAssetsStore((s) => s.upsertAsset);
  const disposeAsset = useAssetsStore((s) => s.disposeAsset);
  const removeAsset = useAssetsStore((s) => s.removeAsset);

  const [catFilter, setCatFilter] = useState<"all" | AssetCategory>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AssetStatus>("all");
  const [editing, setEditing] = useState<FixedAsset | null>(null);
  const [disposing, setDisposing] = useState<AssetRow | null>(null);
  const [disposeDate, setDisposeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [disposeValue, setDisposeValue] = useState("0");
  const [disposeNote, setDisposeNote] = useState("");

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const rows: AssetRow[] = useMemo(
    () =>
      assets.map((a) => ({
        ...a,
        ...calcAssetValuation(a, todayIso),
      })),
    [assets, todayIso],
  );

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (catFilter !== "all" && r.category !== catFilter) return false;
        if (statusFilter !== "all" && r.status !== statusFilter) return false;
        return true;
      }),
    [rows, catFilter, statusFilter],
  );

  const totals = useMemo(() => {
    const active = rows.filter((r) => r.status !== "disposed");
    return {
      grossCost: active.reduce((s, r) => s + r.costNu, 0),
      accumDep: active.reduce((s, r) => s + r.accumulatedDepreciation, 0),
      wdv: active.reduce((s, r) => s + r.writtenDownValue, 0),
      annualDep: active.reduce((s, r) => s + r.annualDepreciation, 0),
      warrantyAlerts: active.filter(
        (r) => r.warrantyStatus === "expiring_soon" || r.warrantyStatus === "expired",
      ).length,
    };
  }, [rows]);

  const byCategory = useMemo(() => {
    const map = new Map<AssetCategory, { count: number; cost: number; wdv: number; dep: number }>();
    for (const r of rows) {
      if (r.status === "disposed") continue;
      const cur = map.get(r.category) ?? { count: 0, cost: 0, wdv: 0, dep: 0 };
      cur.count += 1;
      cur.cost += r.costNu;
      cur.wdv += r.writtenDownValue;
      cur.dep += r.annualDepreciation;
      map.set(r.category, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].cost - a[1].cost);
  }, [rows]);

  const columns: ColumnDef<AssetRow, unknown>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Asset",
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-semibold text-[var(--hos-ink)]">
              {row.original.name}
            </div>
            <div className="font-mono text-[10px] text-[var(--hos-ink-3)]">
              {row.original.assetCode} · {row.original.location || "Unassigned"}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => (
          <span className="text-xs text-[var(--hos-ink-2)]">
            {assetCategoryMeta(row.original.category).label}
          </span>
        ),
      },
      {
        accessorKey: "purchaseDate",
        header: "Purchased",
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums">{row.original.purchaseDate}</span>
        ),
      },
      {
        accessorKey: "costNu",
        header: "Gross Cost",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums">
            {formatNu(row.original.costNu)}
          </span>
        ),
      },
      {
        accessorKey: "annualDepreciation",
        header: "Annual Dep.",
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-[var(--hos-ruby)]">
            −{formatNu(row.original.annualDepreciation)}
            <span className="ml-1 text-[10px] text-[var(--hos-ink-3)]">
              ({row.original.depreciationRatePct}% {row.original.depreciationMethod.toUpperCase()})
            </span>
          </span>
        ),
      },
      {
        accessorKey: "writtenDownValue",
        header: "Book Value (WDV)",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-bold tabular-nums text-[var(--hos-emerald)]">
            {formatNu(row.original.writtenDownValue)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            <Badge
              tone={
                row.original.status === "active"
                  ? "success"
                  : row.original.status === "repair"
                    ? "vip"
                    : "danger"
              }
            >
              {row.original.status}
            </Badge>
            {row.original.warrantyStatus === "expiring_soon" ? (
              <Badge tone="vip">Warranty soon</Badge>
            ) : row.original.warrantyStatus === "expired" ? (
              <Badge tone="danger">Warranty exp.</Badge>
            ) : null}
          </div>
        ),
      },
    ],
    [],
  );

  function exportAuditorCsv() {
    const res = csv(
      `fixed-assets-register-${todayIso}.csv`,
      [
        "Code",
        "Asset",
        "Category",
        "Location",
        "Purchase_Date",
        "Cost_Nu",
        "Salvage_Nu",
        "Method",
        "Rate_Pct",
        "Accum_Dep_Nu",
        "Annual_Dep_Nu",
        "WDV_Nu",
        "Serial_No",
        "Invoice_Ref",
        "Supplier",
        "Warranty_Expiry",
        "Status",
        "Disposal_Date",
        "Disposal_Value_Nu",
        "Gain_Loss_Nu",
      ],
      rows.map((r) => [
        r.assetCode,
        r.name,
        assetCategoryMeta(r.category).label,
        r.location,
        r.purchaseDate,
        r.costNu,
        r.salvageNu,
        r.depreciationMethod.toUpperCase(),
        r.depreciationRatePct,
        r.accumulatedDepreciation,
        r.annualDepreciation,
        r.writtenDownValue,
        r.serialNo,
        r.invoiceRef,
        r.supplier,
        r.warrantyExpiry,
        r.status,
        r.disposedDate,
        r.disposedValueNu,
        r.disposalGainLoss ?? "",
      ]),
    );
    toast.success(`Exported ${res.rows} assets`, { description: res.filename });
  }

  return (
    <ModuleFrame
      eyebrow="Finance · Property Register"
      title="Fixed Assets & Depreciation"
      description="Complete hotel asset register · DRC WDV/SLM depreciation · feeds directly into BIT Filing Wizard"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" asChild>
            <Link to="/finance?tab=bit">BIT Wizard</Link>
          </Button>
          <Button size="sm" variant="secondary" onClick={exportAuditorCsv}>
            <Download className="mr-1 size-3.5" /> CSV
          </Button>
          <Button size="sm" onClick={() => setEditing(makeBlankAsset(assets.length + 1))}>
            <Plus className="mr-1 size-3.5" /> Add Asset
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Top KPI Strip */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <GlassPanel className="p-3">
            <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Gross Cost</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(totals.grossCost)}</div>
          </GlassPanel>
          <GlassPanel className="p-3">
            <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Accum. Dep.</div>
            <div className="mt-1 text-lg font-bold tabular-nums text-[var(--hos-ruby)]">
              −{formatNu(totals.accumDep)}
            </div>
          </GlassPanel>
          <GlassPanel className="p-3">
            <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Net Book (WDV)</div>
            <div className="mt-1 text-lg font-bold tabular-nums text-[var(--hos-emerald)]">
              {formatNu(totals.wdv)}
            </div>
          </GlassPanel>
          <GlassPanel className="p-3">
            <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">FY Depreciation</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{formatNu(totals.annualDep)}</div>
          </GlassPanel>
          <GlassPanel className="p-3">
            <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
              <ShieldAlert className="size-3.5" aria-hidden /> Warranties
            </div>
            <div className="mt-1 text-lg font-bold tabular-nums">
              {totals.warrantyAlerts > 0 ? `${totals.warrantyAlerts} alerts` : "All OK"}
            </div>
          </GlassPanel>
        </div>

        {/* Category Summary Chips */}
        {byCategory.length > 0 ? (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {byCategory.map(([cat, stats]) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(catFilter === cat ? "all" : cat)}
                className={`min-w-[150px] shrink-0 rounded-xl border p-2.5 text-left transition-colors ${
                  catFilter === cat
                    ? "border-[var(--hos-primary)] bg-[var(--hos-primary)]/10"
                    : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
                }`}
              >
                <div className="truncate text-[11px] font-bold text-[var(--hos-ink)]">
                  {assetCategoryMeta(cat).label}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--hos-ink-3)]">
                  {stats.count} items · WDV {formatNu(stats.wdv)}
                </div>
              </button>
            ))}
          </div>
        ) : null}

        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(["all", "active", "repair", "disposed"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-9 rounded-lg border px-3 font-semibold capitalize ${
                statusFilter === st
                  ? "border-[var(--hos-primary)] bg-[var(--hos-primary)]/10 text-[var(--hos-primary)]"
                  : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
              }`}
            >
              {st}
            </button>
          ))}
          {catFilter !== "all" ? (
            <button
              type="button"
              onClick={() => setCatFilter("all")}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[var(--hos-line)]/50 px-2.5 font-semibold text-[var(--hos-ink)]"
            >
              Clear category <X className="size-3" />
            </button>
          ) : null}
        </div>

        {/* Responsive TanStack v8 DataTable */}
        <DataTable
          data={filtered}
          columns={columns}
          getRowId={(r) => r.id}
          searchable
          searchPlaceholder="Search asset, code, room, serial…"
          pageSize={15}
          emptyTitle="No assets found"
          emptyDescription="Add your hotel's buildings, furniture, kitchen gear, vehicles, and POS hardware."
          onRowClick={(r) => setEditing({ ...r })}
        />
      </div>

      {/* Add / Edit Asset Modal */}
      {editing ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit fixed asset"
          onClick={() => setEditing(null)}
        >
          <div
            className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] pb-[env(safe-area-inset-bottom)] shadow-[var(--hos-elevated-shadow)] sm:rounded-2xl sm:pb-0"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between border-b border-[var(--hos-line)] px-4 py-3">
              <h3 className="m-0 text-sm font-bold text-[var(--hos-ink)]">
                {assets.some((a) => a.id === editing.id) ? "Edit Asset" : "New Fixed Asset"} · {editing.assetCode}
              </h3>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close">
                <X className="size-4 text-[var(--hos-ink-3)]" />
              </button>
            </header>

            <div className="grid gap-3 overflow-y-auto p-4 text-xs sm:grid-cols-2">
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Asset Name *
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Daikin Split AC"
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
                />
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Asset Code
                <input
                  value={editing.assetCode}
                  onChange={(e) => setEditing({ ...editing, assetCode: e.target.value })}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
                />
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Category (auto-sets DRC rate)
                <select
                  value={editing.category}
                  onChange={(e) => {
                    const cat = e.target.value as AssetCategory;
                    setEditing({
                      ...editing,
                      category: cat,
                      depreciationRatePct: assetCategoryMeta(cat).drcRatePct,
                    });
                  }}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2"
                >
                  {ASSET_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.drcRatePct}%)
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Location / Room
                <input
                  value={editing.location}
                  onChange={(e) => setEditing({ ...editing, location: e.target.value })}
                  placeholder="e.g. Room 201 / Main Kitchen"
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
                />
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Purchase Date
                <input
                  type="date"
                  value={editing.purchaseDate}
                  onChange={(e) => setEditing({ ...editing, purchaseDate: e.target.value })}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
                />
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Gross Cost (Nu) *
                <input
                  type="number"
                  min={0}
                  value={editing.costNu}
                  onChange={(e) => setEditing({ ...editing, costNu: Number(e.target.value) || 0 })}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
                />
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Salvage / Residual Value (Nu)
                <input
                  type="number"
                  min={0}
                  value={editing.salvageNu}
                  onChange={(e) => setEditing({ ...editing, salvageNu: Number(e.target.value) || 0 })}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                  Method
                  <select
                    value={editing.depreciationMethod}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        depreciationMethod: e.target.value as DepreciationMethod,
                      })
                    }
                    className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2"
                  >
                    <option value="wdv">WDV (Reducing)</option>
                    <option value="slm">SLM (Straight)</option>
                  </select>
                </label>
                <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                  Rate (%)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editing.depreciationRatePct}
                    onChange={(e) =>
                      setEditing({ ...editing, depreciationRatePct: Number(e.target.value) || 0 })
                    }
                    className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 font-mono"
                  />
                </label>
              </div>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Serial / Tag No
                <input
                  value={editing.serialNo}
                  onChange={(e) => setEditing({ ...editing, serialNo: e.target.value })}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
                />
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Supplier &amp; Invoice Ref
                <input
                  value={editing.invoiceRef}
                  onChange={(e) => setEditing({ ...editing, invoiceRef: e.target.value })}
                  placeholder="e.g. PUR-2026-041"
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
                />
              </label>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                Warranty Expiry
                <input
                  type="date"
                  value={editing.warrantyExpiry}
                  onChange={(e) => setEditing({ ...editing, warrantyExpiry: e.target.value })}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                  Condition
                  <select
                    value={editing.condition}
                    onChange={(e) =>
                      setEditing({ ...editing, condition: e.target.value as AssetCondition })
                    }
                    className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2"
                  >
                    <option value="new">New</option>
                    <option value="good">Good</option>
                    <option value="fair">Fair</option>
                    <option value="poor">Poor</option>
                  </select>
                </label>
                <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                  Status
                  <select
                    value={editing.status}
                    onChange={(e) =>
                      setEditing({ ...editing, status: e.target.value as AssetStatus })
                    }
                    className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2"
                  >
                    <option value="active">Active</option>
                    <option value="repair">In Repair</option>
                    <option value="disposed">Disposed</option>
                  </select>
                </label>
              </div>
              <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)] sm:col-span-2">
                Notes
                <textarea
                  rows={2}
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] p-2"
                />
              </label>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hos-line)] px-4 py-3">
              <div className="flex gap-2">
                {assets.some((a) => a.id === editing.id) && editing.status !== "disposed" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const row = rows.find((r) => r.id === editing.id);
                      if (row) {
                        setDisposing(row);
                        setDisposeValue(String(row.writtenDownValue));
                        setEditing(null);
                      }
                    }}
                  >
                    Dispose / Sell
                  </Button>
                ) : null}
                {assets.some((a) => a.id === editing.id) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      removeAsset(editing.id);
                      setEditing(null);
                      toast.success("Asset removed");
                    }}
                  >
                    <Trash2 className="size-3.5 text-[var(--hos-ruby)]" />
                  </Button>
                ) : null}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (!editing.name.trim()) {
                      toast.error("Asset name is required");
                      return;
                    }
                    upsertAsset(editing);
                    setEditing(null);
                    toast.success(`Saved ${editing.assetCode}`);
                  }}
                >
                  Save Asset
                </Button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}

      {/* Dispose Asset Modal */}
      {disposing ? (
        <div
          className="fixed inset-0 z-[85] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setDisposing(null)}
        >
          <div
            className="flex w-full max-w-md flex-col gap-3 rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-2xl sm:pb-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="m-0 text-sm font-bold text-[var(--hos-ink)]">
              Dispose · {disposing.name}
            </h3>
            <p className="m-0 text-xs text-[var(--hos-ink-3)]">
              Current WDV: <strong>{formatNu(disposing.writtenDownValue)}</strong> · Gain/Loss:{" "}
              <strong>
                {formatNu((Number(disposeValue) || 0) - disposing.writtenDownValue)}
              </strong>
            </p>
            <label className="grid gap-1 text-xs font-semibold">
              Disposal Date
              <input
                type="date"
                value={disposeDate}
                onChange={(e) => setDisposeDate(e.target.value)}
                className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Sale / Scrap Proceeds (Nu)
              <input
                type="number"
                min={0}
                value={disposeValue}
                onChange={(e) => setDisposeValue(e.target.value)}
                className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 font-mono"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Reason / Note
              <input
                value={disposeNote}
                onChange={(e) => setDisposeNote(e.target.value)}
                placeholder="Sold / scrapped / damaged"
                className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <Button size="sm" variant="secondary" onClick={() => setDisposing(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  disposeAsset(disposing.id, disposeDate, Number(disposeValue) || 0, disposeNote);
                  setDisposing(null);
                  setDisposeNote("");
                  toast.success("Asset marked disposed");
                }}
              >
                Confirm Disposal
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </ModuleFrame>
  );
}
