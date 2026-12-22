import { BookOpen, Library, Link2, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  EmptyState,
  GlassPanel,
  MorphTabs,
  ModuleFrame,
} from "@hos-v2/ui";
import { newIdempotencyKey, runCommand, sessionPropertyId } from "../lib/api";
import { openPosTillTab } from "../lib/open-pos-till";
import { formatNu } from "../lib/front-office-store";
import { useFnbStore } from "../lib/fnb-store";
import { useInventoryStore } from "../lib/inventory-store";
import { hydrateInventoryFromApi } from "../lib/inventory-remote";
import { useCatalogRevPoll } from "../lib/use-catalog-rev-poll";
import { MenuLibraryPanel } from "./MenuLibraryPanel";

type MenuCategory =
  | "restaurant"
  | "bar"
  | "cafe"
  | "room_service"
  | "banquet";

type SellSize = "pek" | "bottle" | "single" | "case";

type MenuAdminItem = {
  id: string;
  name: string;
  category: string;
  netPrice: number;
  outletId: string | null;
  active: boolean;
  station: string | null;
  sellSize: string | null;
  inventorySkuCode: string | null;
  barcode?: string | null;
  costPrice?: number;
  gstRate?: number;
  skuCode?: string | null;
  description?: string | null;
  version: number;
};

type CatFilter = "all" | MenuCategory;

/** Onboarding stored descriptive groups ("Bhutanese Beer"); fold them into the POS category tabs. */
function categoryTab(m: MenuAdminItem): MenuCategory {
  const c = m.category.toLowerCase();
  if (c === "restaurant" || c === "bar" || c === "cafe" || c === "room_service" || c === "banquet") return c;
  if (m.sellSize || (m.station === "bar" && !c.includes("cafe"))) return "bar";
  if (c.includes("cafe") || c.includes("coffee") || c.includes("tea")) return "cafe";
  return "restaurant";
}

const CATEGORIES: { id: MenuCategory; label: string }[] = [
  { id: "restaurant", label: "Restaurant" },
  { id: "bar", label: "Bar" },
  { id: "cafe", label: "Cafe" },
  { id: "room_service", label: "Room service" },
  { id: "banquet", label: "Banquet" },
];

const STATIONS = ["kitchen", "bar", "pass", "bakery"] as const;
const SELL_SIZES: { id: SellSize; label: string }[] = [
  { id: "pek", label: "Pek (30ml)" },
  { id: "bottle", label: "Bottle" },
  { id: "single", label: "Single" },
  { id: "case", label: "Case" },
];

const emptyForm = {
  id: "" as string,
  name: "",
  category: "restaurant" as MenuCategory,
  netPrice: "",
  station: "kitchen" as (typeof STATIONS)[number],
  sellSize: "" as "" | SellSize,
  inventorySkuCode: "",
  barcode: "",
  costPrice: "",
  gstRate: "0.05",
  skuCode: "",
  description: "",
  active: true,
};

export function MenuPage() {
  const [, start] = useTransition();
  const hydrateCatalog = useFnbStore((s) => s.hydrateCatalog);
  const skus = useInventoryStore((s) => s.skus);
  const barSkus = useMemo(
    () => skus.filter((s) => s.category === "bar" || Boolean(s.barKind)),
    [skus],
  );

  const [items, setItems] = useState<MenuAdminItem[]>([]);
  const [source, setSource] = useState<string>("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cat, setCat] = useState<CatFilter>("all");
  const [q, setQ] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [params, setParams] = useSearchParams();
  const libraryOpen = params.get("library") === "1";
  const setLibraryOpen = (open: boolean) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (open) next.set("library", "1");
        else next.delete("library");
        return next;
      },
      { replace: true },
    );

  const load = useCallback(() => {
    start(() => {
      void (async () => {
        const res = await runCommand<{
          items: MenuAdminItem[];
          source: string;
        }>("menu.list", {
          includeInactive: true,
          idempotencyKey: newIdempotencyKey(),
        });
        if (!res.ok) {
          setLoadError(res.error);
          toast.error("Could not load menu", { description: res.error });
          return;
        }
        setLoadError(null);
        setItems(res.data.items);
        setSource(res.data.source);
      })();
    });
  }, []);

  useEffect(() => {
    load();
    void hydrateInventoryFromApi();
  }, [load]);

  useCatalogRevPoll(sessionPropertyId() || null, () => {
    load();
    void hydrateInventoryFromApi();
  });

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((m) => {
      if (cat !== "all" && categoryTab(m) !== cat) return false;
      if (!needle) return true;
      return (
        m.name.toLowerCase().includes(needle) ||
        (m.inventorySkuCode ?? "").toLowerCase().includes(needle) ||
        (m.barcode ?? "").toLowerCase().includes(needle) ||
        (m.skuCode ?? "").toLowerCase().includes(needle)
      );
    });
  }, [items, cat, q]);

  const beginEdit = (m: MenuAdminItem) => {
    setForm({
      id: m.id,
      name: m.name,
      category: categoryTab(m),
      netPrice: String(m.netPrice),
      station: (STATIONS.includes(m.station as (typeof STATIONS)[number])
        ? m.station
        : m.category === "bar"
          ? "bar"
          : "kitchen") as (typeof STATIONS)[number],
      sellSize: (m.sellSize as SellSize) || "",
      inventorySkuCode: m.inventorySkuCode ?? "",
      barcode: m.barcode ?? "",
      costPrice: m.costPrice != null ? String(m.costPrice) : "",
      gstRate: m.gstRate != null ? String(m.gstRate) : "0.05",
      skuCode: m.skuCode ?? "",
      description: m.description ?? "",
      active: m.active,
    });
  };

  const resetForm = () => setForm(emptyForm);

  const save = () => {
    const name = form.name.trim();
    const netPrice = Number(form.netPrice);
    if (!name) {
      toast.error("Name required");
      return;
    }
    if (!Number.isFinite(netPrice) || netPrice < 0) {
      toast.error("Net price must be Nu ≥ 0");
      return;
    }
    if (form.sellSize && !form.inventorySkuCode.trim()) {
      toast.error("Bar sell size needs a Stock SKU code");
      return;
    }
    setSaving(true);
    start(() => {
      void (async () => {
        const res = await runCommand<MenuAdminItem>("menu.upsert", {
          id: form.id || undefined,
          name,
          category: form.category,
          netPrice,
          station: form.station,
          sellSize: form.sellSize || null,
          inventorySkuCode: form.inventorySkuCode.trim() || null,
          barcode: form.barcode.trim() || null,
          costPrice: Number(form.costPrice) || 0,
          gstRate: Number(form.gstRate) || 0.05,
          skuCode: form.skuCode.trim() || null,
          description: form.description.trim() || null,
          active: form.active,
          idempotencyKey: newIdempotencyKey(),
        });
        setSaving(false);
        if (!res.ok) {
          toast.error("Save failed", { description: res.error });
          return;
        }
        toast.success(form.id ? "Menu item updated" : "Menu item created", {
          description: res.data.name,
        });
        resetForm();
        load();
        void hydrateCatalog();
      })();
    });
  };

  const toggleActive = (m: MenuAdminItem) => {
    start(() => {
      void (async () => {
        const res = await runCommand<MenuAdminItem>("menu.setActive", {
          id: m.id,
          active: !m.active,
          idempotencyKey: newIdempotencyKey(),
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(res.data.active ? "Activated" : "Deactivated", {
          description: m.name,
        });
        load();
        void hydrateCatalog();
      })();
    });
  };

  return (
    <ModuleFrame
      title="Products"
      description="Gokora-style product master · barcode · cost · GST · stock SKU · POS sell price"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => load()}
            className="!min-h-9"
          >
            <RefreshCw className="mr-1 size-3.5" aria-hidden />
            Refresh
          </Button>
          <button
            type="button"
            onClick={() => openPosTillTab()}
            className="inline-flex cursor-pointer items-center rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs font-semibold"
          >
            Open POS ↗
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="size-5 text-[var(--hos-primary)]" aria-hidden />
              <h1 className="m-0 text-2xl font-bold tracking-tight text-[var(--hos-ink)]">
                Products
              </h1>
              <Badge tone="vip">F&B</Badge>
              {source ? (
                <Badge tone="teal">{source}</Badge>
              ) : null}
            </div>
            <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
              Create / edit items · bar pek/bottle → Stock code · Purchase receives that SKU
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => setLibraryOpen(true)}
              className="hos-btn-ink !min-h-9"
              data-testid="menu-open-library"
            >
              <Library className="mr-1 size-3.5" aria-hidden />
              Add from menu library
            </Button>
            <Link
              to="/stock"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs font-semibold text-[var(--hos-primary)]"
            >
              <Link2 className="size-3.5" aria-hidden />
              Stock SKUs →
            </Link>
            <Link
              to="/purchases"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-xs font-semibold text-[var(--hos-primary)]"
            >
              Purchase / GRN →
            </Link>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <GlassPanel className="relative flex min-h-[min(70vh,720px)] flex-col gap-3 p-3">
            {libraryOpen ? (
              <MenuLibraryPanel
                onClose={() => setLibraryOpen(false)}
                onAdded={() => {
                  load();
                  void hydrateCatalog();
                }}
              />
            ) : null}
            <MorphTabs
              glowId="menuCatGlow"
              value={cat}
              onChange={(v) => setCat(v as CatFilter)}
              items={[
                { id: "all", label: "All" },
                ...CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
              ]}
            />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.currentTarget.blur();
                  setQ("");
                }
              }}
              placeholder="Search name, barcode, or SKU…"
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 py-2 text-sm font-medium outline-none focus:border-[var(--hos-primary)]"
            />
            {loadError ? (
              <EmptyState
                title="Menu load failed"
                description={loadError}
                action={
                  <Button size="sm" onClick={() => load()}>
                    Retry
                  </Button>
                }
              />
            ) : filtered.length === 0 ? (
              <EmptyState
                title="No menu items"
                description="Pick ready dishes and drinks from the Bhutan menu library, or create your own item on the right."
                action={
                  <Button size="sm" onClick={() => setLibraryOpen(true)}>
                    Open menu library
                  </Button>
                }
              />
            ) : (
              <div className="hos-scrollbar-slim max-h-[min(70vh,720px)] overflow-auto rounded-lg border border-[var(--hos-line)]">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="sticky top-0 bg-[var(--hos-cell)] text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                    <tr>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Barcode</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Cat</th>
                      <th className="px-3 py-2 tabular-nums">Sell</th>
                      <th className="px-3 py-2 tabular-nums">Cost</th>
                      <th className="px-3 py-2 tabular-nums">GST</th>
                      <th className="px-3 py-2">Stock / on hand</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((m) => (
                      <tr
                        key={m.id}
                        className="border-t border-[var(--hos-line)] bg-[var(--hos-canvas)]"
                      >
                        <td className="px-3 py-2 font-semibold text-[var(--hos-ink)]">
                          {m.name}
                          {m.sellSize ? (
                            <span className="ml-1 rounded bg-[var(--hos-primary)]/15 px-1 text-[9px] font-bold uppercase text-[var(--hos-primary)]">
                              {m.sellSize}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[var(--hos-ink-2)]">
                          {m.barcode ?? "—"}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[var(--hos-ink-2)]">
                          {m.skuCode || m.inventorySkuCode || "—"}
                        </td>
                        <td className="px-3 py-2 text-[var(--hos-ink-2)]">
                          {m.category}
                        </td>
                        <td className="px-3 py-2 tabular-nums font-bold">
                          {formatNu(m.netPrice)}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-[var(--hos-ink-2)]">
                          {m.costPrice != null ? formatNu(m.costPrice) : "—"}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-[var(--hos-ink-2)]">
                          {m.gstRate != null ? `${Math.round(m.gstRate * 100)}%` : "5%"}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[var(--hos-ink-2)]">
                          {m.inventorySkuCode ?? "—"}
                          {(() => {
                            const sku = skus.find(
                              (s) =>
                                s.code.toUpperCase() ===
                                (m.inventorySkuCode ?? "").toUpperCase(),
                            );
                            return sku ? ` · ${sku.onHand} ${sku.uom}` : "";
                          })()}
                        </td>
                        <td className="px-3 py-2">
                          {m.active ? (
                            <Badge tone="success">Active</Badge>
                          ) : (
                            <Badge tone="danger">Off</Badge>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            <Button
                              size="sm"
                              variant="secondary"
                              className="!min-h-8 !px-2 text-[11px]"
                              onClick={() => beginEdit(m)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="!min-h-8 !px-2 text-[11px]"
                              onClick={() => toggleActive(m)}
                            >
                              {m.active ? "Deactivate" : "Activate"}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="m-0 text-[10px] text-[var(--hos-ink-3)]">
              {filtered.length} shown · {items.length} total
            </p>
          </GlassPanel>

          <GlassPanel className="flex flex-col gap-3 p-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 text-sm font-extrabold text-[var(--hos-ink)]">
                {form.id ? "Edit item" : "New item"}
              </h2>
              {form.id ? (
                <Button size="sm" variant="ghost" onClick={resetForm}>
                  Clear
                </Button>
              ) : null}
            </div>

            <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              Name
              <input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-semibold text-[var(--hos-ink)]"
                placeholder="e.g. Red Label Pek"
              />
            </label>

            <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              Category
              <select
                value={form.category}
                onChange={(e) => {
                  const category = e.target.value as MenuCategory;
                  setForm((f) => ({
                    ...f,
                    category,
                    station:
                      category === "bar"
                        ? "bar"
                        : category === "cafe"
                          ? "pass"
                          : "kitchen",
                  }));
                }}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-semibold"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              SKU / barcode / cost
              <input
                value={form.skuCode}
                onChange={(e) => setForm((f) => ({ ...f, skuCode: e.target.value }))}
                placeholder="SKU code"
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 font-mono text-xs"
              />
              <input
                value={form.barcode}
                onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                placeholder="Barcode"
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 font-mono text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={form.costPrice}
                  onChange={(e) => setForm((f) => ({ ...f, costPrice: e.target.value }))}
                  placeholder="Cost Nu"
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  max={0.5}
                  step={0.01}
                  value={form.gstRate}
                  onChange={(e) => setForm((f) => ({ ...f, gstRate: e.target.value }))}
                  placeholder="GST rate"
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs tabular-nums"
                />
              </div>
              <input
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Description"
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs"
              />
            </label>

            <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              Net price (Nu, before SC/GST)
              <input
                type="number"
                min={0}
                step={1}
                value={form.netPrice}
                onChange={(e) =>
                  setForm((f) => ({ ...f, netPrice: e.target.value }))
                }
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-bold tabular-nums"
              />
            </label>

            <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              KDS station
              <select
                value={form.station}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    station: e.target.value as (typeof STATIONS)[number],
                  }))
                }
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-semibold"
              >
                {STATIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>

            <div className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] p-2.5">
              <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                Bar / stock link
              </div>
              <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                Sell size
                <select
                  value={form.sellSize}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      sellSize: e.target.value as "" | SellSize,
                    }))
                  }
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm font-semibold"
                >
                  <option value="">None (food / no drain)</option>
                  {SELL_SIZES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-2 grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                Stock SKU code
                <select
                  value={form.inventorySkuCode}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      inventorySkuCode: e.target.value,
                    }))
                  }
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 font-mono text-xs font-semibold"
                >
                  <option value="">— none —</option>
                  {barSkus.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="m-0 mt-2 text-[10px] leading-snug text-[var(--hos-ink-3)]">
                Purchase GRN to this code raises on-hand; POS settle of this sell size drains it.
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-[var(--hos-ink)]">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) =>
                  setForm((f) => ({ ...f, active: e.target.checked }))
                }
              />
              Active on POS
            </label>

            <Button
              className="hos-btn-ink !min-h-11 w-full"
              disabled={saving}
              onClick={save}
            >
              <Plus className="mr-1 size-4" aria-hidden />
              {form.id ? "Save changes" : "Create menu item"}
            </Button>
          </GlassPanel>
        </div>
      </div>
    </ModuleFrame>
  );
}
