import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  DeskSidebar,
  EmptyState,
  SheetContextMenu,
  SheetFrame,
  SheetGrid,
  SheetMoreMenu,
  SheetRibbon,
  copySheetText,
  useSheetContextMenu,
} from "@hos-v2/ui";
import { newIdempotencyKey, runCommand, sessionPropertyId } from "../lib/api";
import { openPosTillTab } from "../lib/open-pos-till";
import { formatNu } from "../lib/front-office-store";
import { useFnbStore } from "../lib/fnb-store";
import { useInventoryStore } from "../lib/inventory-store";
import { hydrateInventoryFromApi } from "../lib/inventory-remote";
import { useCatalogRevPoll } from "../lib/use-catalog-rev-poll";
import { exportCsv } from "../lib/finance-reports";
import { rawAmount } from "../lib/finance-books-api";
import { MenuLibraryPanel } from "./MenuLibraryPanel";

type MenuCategory = "restaurant" | "bar" | "cafe" | "room_service" | "banquet";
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
  const navigate = useNavigate();
  const sheetMenu = useSheetContextMenu();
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
  const [panelOpen, setPanelOpen] = useState(false);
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
          toast.error("Could not load products", { description: res.error });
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

  const onHandFor = (m: MenuAdminItem) => {
    const sku = skus.find((s) => s.code.toUpperCase() === (m.inventorySkuCode ?? "").toUpperCase());
    return sku ? `${sku.onHand} ${sku.uom}` : "—";
  };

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
    setPanelOpen(true);
  };

  const resetForm = () => {
    setForm(emptyForm);
    setPanelOpen(false);
  };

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
        toast.success(form.id ? "Product updated" : "Product registered", {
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

  const exportProducts = () => {
    const res = exportCsv(
      "products.csv",
      ["Barcode", "Name", "Category", "On-hand", "Cost", "Sell", "GST", "Status"],
      filtered.map((m) => [
        m.barcode ?? "",
        m.name,
        categoryTab(m),
        onHandFor(m),
        String(m.costPrice ?? 0),
        String(m.netPrice),
        String(m.gstRate ?? 0.05),
        m.active ? "Active" : "Off",
      ]),
    );
    toast.success(`Exported ${res.rows} products`);
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="Products"
        tabs={[
          { id: "all", label: "All" },
          ...CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
        ]}
        tab={cat}
        onTab={(id) => setCat(id as CatFilter)}
        find={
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
            placeholder="Search name, barcode, or SKU"
            className="min-w-[180px] flex-1"
            aria-label="Search products"
          />
        }
        totals={`${filtered.length} shown · ${items.length} total${source ? ` · ${source}` : ""}`}
        more={
          <SheetMoreMenu
            items={[
              { id: "refresh", label: "Refresh", onSelect: () => load() },
              { id: "excel", label: "Export Excel", onSelect: exportProducts, disabled: filtered.length === 0 },
              { id: "library", label: "Library", onSelect: () => setLibraryOpen(true) },
              { id: "stock", label: "Stock", onSelect: () => navigate("/stock") },
              { id: "pos", label: "POS", onSelect: () => openPosTillTab() },
            ]}
          />
        }
        primary={
          <Button
            size="sm"
            onClick={() => {
              setForm(emptyForm);
              setPanelOpen(true);
            }}
            data-testid="product-register"
          >
            <Plus className="mr-1 size-3.5" /> Register product
          </Button>
        }
      />
      <SheetGrid>
        <div className="relative flex min-h-0 flex-1">
          <div className="hos-sheet-scroll relative min-h-0 min-w-0 flex-1">
            {libraryOpen ? (
              <MenuLibraryPanel
                onClose={() => setLibraryOpen(false)}
                onAdded={() => {
                  load();
                  void hydrateCatalog();
                }}
              />
            ) : null}
            {loadError ? (
              <EmptyState
                title="Product load failed"
                description={loadError}
                action={
                  <Button size="sm" onClick={() => load()}>
                    Retry
                  </Button>
                }
              />
            ) : filtered.length === 0 ? (
              <EmptyState
                title="No products"
                description="Register a dish or drink, or add items from the Bhutan menu library."
                action={
                  <Button size="sm" onClick={() => setLibraryOpen(true)}>
                    Open menu library
                  </Button>
                }
              />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Category</th>
                    <th className="text-right">On-hand</th>
                    <th className="text-right">Cost</th>
                    <th className="text-right">Sell</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((m) => (
                    <tr
                      key={m.id}
                      className="hos-sheet-row"
                      data-clickable="true"
                      onClick={() => beginEdit(m)}
                      onContextMenu={(e) =>
                        sheetMenu.openAt(e, [
                          { id: "open", label: "Open product", onSelect: () => beginEdit(m) },
                          {
                            id: "copy",
                            label: "Copy barcode",
                            disabled: !m.barcode,
                            onSelect: () => {
                              if (!m.barcode) return;
                              void copySheetText(m.barcode).then((ok) => {
                                if (ok) toast.success("Barcode copied");
                                else toast.error("Could not copy barcode");
                              });
                            },
                          },
                        ])
                      }
                    >
                      <td className="font-semibold text-[var(--hos-ink)]">
                        {m.name}
                        {m.sellSize ? (
                          <span className="ml-1 rounded bg-[var(--hos-primary)]/15 px-1 text-[9px] font-bold uppercase text-[var(--hos-primary)]">
                            {m.sellSize}
                          </span>
                        ) : null}
                      </td>
                      <td className="capitalize text-[var(--hos-ink-2)]">{categoryTab(m).replace("_", " ")}</td>
                      <td className="text-right font-mono tabular-nums">{onHandFor(m)}</td>
                      <td className="text-right font-mono tabular-nums">{m.costPrice != null ? formatNu(m.costPrice) : "—"}</td>
                      <td className="text-right font-mono font-semibold tabular-nums">{formatNu(m.netPrice)}</td>
                      <td>{m.active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Off</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <DeskSidebar
            open={panelOpen}
            kicker={form.id ? "Product 360" : "New registry"}
            title={form.id ? form.name || "Product" : "Register product"}
            onClose={resetForm}
            closeDisabled={saving}
            testId={form.id ? "product-360-sidebar" : "product-register-sidebar"}
            footer={
              <Button className="w-full" disabled={saving} onClick={save}>
                {form.id ? "Save changes" : "Save product"}
              </Button>
            }
          >
              <div className="flex flex-col gap-2">
                <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Name
                  <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm font-semibold" />
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Category
                  <select
                    value={form.category}
                    onChange={(e) => {
                      const category = e.target.value as MenuCategory;
                      setForm((f) => ({
                        ...f,
                        category,
                        station: category === "bar" ? "bar" : category === "cafe" ? "pass" : "kitchen",
                      }));
                    }}
                    className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm font-semibold"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid min-w-0 gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                    Barcode
                    <input value={form.barcode} onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 font-mono text-xs" />
                  </label>
                  <label className="grid min-w-0 gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                    SKU
                    <input value={form.skuCode} onChange={(e) => setForm((f) => ({ ...f, skuCode: e.target.value }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 font-mono text-xs" />
                  </label>
                  <label className="grid min-w-0 gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                    Cost Nu
                    <input value={form.costPrice} onChange={(e) => setForm((f) => ({ ...f, costPrice: rawAmount(e.target.value) }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs tabular-nums" />
                  </label>
                  <label className="grid min-w-0 gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                    Sell Nu
                    <input value={form.netPrice} onChange={(e) => setForm((f) => ({ ...f, netPrice: rawAmount(e.target.value) }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm font-bold tabular-nums" />
                  </label>
                </div>
                <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  GST rate
                  <input value={form.gstRate} onChange={(e) => setForm((f) => ({ ...f, gstRate: rawAmount(e.target.value) }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Description
                  <input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  KDS station
                  <select value={form.station} onChange={(e) => setForm((f) => ({ ...f, station: e.target.value as (typeof STATIONS)[number] }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm">
                    {STATIONS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Sell size
                  <select value={form.sellSize} onChange={(e) => setForm((f) => ({ ...f, sellSize: e.target.value as "" | SellSize }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm">
                    <option value="">None (food / no drain)</option>
                    {SELL_SIZES.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Stock SKU
                  <select value={form.inventorySkuCode} onChange={(e) => setForm((f) => ({ ...f, inventorySkuCode: e.target.value }))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 font-mono text-xs">
                    <option value="">— none —</option>
                    {barSkus.map((s) => (
                      <option key={s.id} value={s.code}>{s.code} · {s.name} · {s.onHand} {s.uom}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
                  Active on POS
                </label>
                <p className="m-0 text-[10px] text-[var(--hos-ink-3)]">
                  Guest table QR stays on the dining QR page. This hub is the staff catalog for POS and stock.
                </p>
                {form.id ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const hit = items.find((m) => m.id === form.id);
                      if (hit) toggleActive(hit);
                    }}
                  >
                    {form.active ? "Deactivate" : "Activate"}
                  </Button>
                ) : null}
              </div>
          </DeskSidebar>
        </div>
      </SheetGrid>
      <SheetContextMenu
        open={Boolean(sheetMenu.menu)}
        x={sheetMenu.menu?.x ?? 0}
        y={sheetMenu.menu?.y ?? 0}
        items={sheetMenu.menu?.items ?? []}
        onClose={sheetMenu.close}
      />
    </SheetFrame>
  );
}
