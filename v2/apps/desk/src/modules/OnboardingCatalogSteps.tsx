import { useMemo, useState } from "react";
import { Check, Search, UtensilsCrossed, Wine, Users, Globe, Phone, Mail } from "lucide-react";
import {
  BHUTAN_FOOD_MENU_CATALOG,
  BHUTAN_LIQUOR_CATALOG,
  BHUTAN_TRAVEL_AGENTS_CATALOG,
  type MasterFoodMenuItem,
  type MasterLiquorItem,
  type MasterTravelAgent,
} from "@hos-v2/domain";

export type FoodSelection = Record<string, { selected: boolean; price: number }>;
export type LiquorSelection = Record<
  string,
  { selected: boolean; pegPrice: number | null; bottlePrice: number }
>;
export type AgentSelection = Record<string, boolean>;

export function initFoodSelection(): FoodSelection {
  const out: FoodSelection = {};
  for (const it of BHUTAN_FOOD_MENU_CATALOG) {
    out[it.sku] = { selected: Boolean(it.defaultSelected), price: it.defaultPrice };
  }
  return out;
}

export function initLiquorSelection(): LiquorSelection {
  const out: LiquorSelection = {};
  for (const it of BHUTAN_LIQUOR_CATALOG) {
    out[it.sku] = {
      selected: Boolean(it.defaultSelected),
      pegPrice: it.defaultPegPrice,
      bottlePrice: it.defaultBottlePrice,
    };
  }
  return out;
}

export function initAgentSelection(): AgentSelection {
  const out: AgentSelection = {};
  for (const it of BHUTAN_TRAVEL_AGENTS_CATALOG) {
    out[it.name] = Boolean(it.defaultSelected);
  }
  return out;
}

const FOOD_CATS = ["All", ...Array.from(new Set(BHUTAN_FOOD_MENU_CATALOG.map((x) => x.category)))];
const LIQUOR_CATS = ["All", "Bhutan Local", "Duty Free", ...Array.from(new Set(BHUTAN_LIQUOR_CATALOG.map((x) => x.category)))];
const AGENT_FILTERS = ["All", "Bhutan", "India"];

export function FoodMenuStep({
  selection,
  onChange,
}: {
  selection: FoodSelection;
  onChange: (next: FoodSelection) => void;
}) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("All");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BHUTAN_FOOD_MENU_CATALOG.filter((it: MasterFoodMenuItem) => {
      if (cat !== "All" && it.category !== cat) return false;
      if (q && !`${it.name} ${it.category} ${it.sku}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [query, cat]);

  const selectedCount = useMemo(
    () => Object.values(selection).filter((v) => v.selected).length,
    [selection],
  );

  const toggleAllVisible = (flag: boolean) => {
    const next = { ...selection };
    for (const it of filtered) {
      next[it.sku] = { ...(next[it.sku] ?? { price: it.defaultPrice }), selected: flag };
    }
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 flex items-center gap-1.5 text-[13px] text-[var(--hos-ink-3)]">
          <UtensilsCrossed className="size-4 text-[var(--hos-gold)]" />
          Tick items to add to your restaurant &amp; café menu.
          <span className="font-mono font-semibold text-[var(--hos-ink)]">
            {selectedCount} / {BHUTAN_FOOD_MENU_CATALOG.length} selected
          </span>
        </p>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => toggleAllVisible(true)} className="rounded-lg border border-[var(--hos-line)] px-2.5 py-1 text-[11px] font-medium text-[var(--hos-ink)] hover:bg-[var(--hos-surface-2)]">
            Select all
          </button>
          <button type="button" onClick={() => toggleAllVisible(false)} className="rounded-lg border border-[var(--hos-line)] px-2.5 py-1 text-[11px] font-medium text-[var(--hos-ink-3)] hover:bg-[var(--hos-surface-2)]">
            Clear
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--hos-ink-3)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Ema Datshi, Momo, Tea, Butter Chicken…"
          className="hos-input w-full !rounded-xl !min-h-10 !pl-9 !pr-3 !text-sm"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FOOD_CATS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCat(c)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              cat === c
                ? "bg-[var(--hos-ink)] text-white"
                : "border border-[var(--hos-line)] bg-[var(--hos-surface)] text-[var(--hos-ink-3)] hover:text-[var(--hos-ink)]"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-1">
        {filtered.map((it) => {
          const st = selection[it.sku] ?? { selected: false, price: it.defaultPrice };
          return (
            <div
              key={it.sku}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                st.selected
                  ? "border-[var(--hos-emerald)]/50 bg-[var(--hos-emerald)]/5"
                  : "border-[var(--hos-line)] bg-[var(--hos-surface)]"
              }`}
            >
              <button
                type="button"
                onClick={() => onChange({ ...selection, [it.sku]: { ...st, selected: !st.selected } })}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${st.selected ? "border-[var(--hos-emerald)] bg-[var(--hos-emerald)] text-white" : "border-[var(--hos-line)]"}`}>
                  {st.selected && <Check className="size-3.5 stroke-[3]" />}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-[var(--hos-ink)]">
                    {it.name}
                    <span className={`ml-1.5 inline-block size-2 rounded-full ${it.veg ? "bg-emerald-500" : "bg-rose-500"}`} title={it.veg ? "Veg" : "Non-Veg"} />
                  </div>
                  <div className="text-[11px] text-[var(--hos-ink-3)]">{it.category}</div>
                </div>
              </button>
              <label className="flex shrink-0 items-center gap-1 text-[11px] text-[var(--hos-ink-3)]">
                Nu.
                <input
                  type="number"
                  min={0}
                  value={st.price}
                  onChange={(e) =>
                    onChange({
                      ...selection,
                      [it.sku]: { ...st, price: Math.max(0, Number(e.target.value) || 0) },
                    })
                  }
                  className="hos-input !w-20 !rounded-lg !min-h-8 !px-2 !text-right font-mono !text-[12px]"
                />
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BarDrinksStep({
  selection,
  onChange,
}: {
  selection: LiquorSelection;
  onChange: (next: LiquorSelection) => void;
}) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("All");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BHUTAN_LIQUOR_CATALOG.filter((it: MasterLiquorItem) => {
      if (cat === "Bhutan Local" && !it.origin.includes("Bhutan Local")) return false;
      else if (cat === "Duty Free" && !it.origin.includes("Duty Free")) return false;
      else if (cat !== "All" && cat !== "Bhutan Local" && cat !== "Duty Free" && it.category !== cat) return false;
      if (q && !`${it.name} ${it.brand} ${it.category} ${it.origin}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [query, cat]);

  const selectedCount = useMemo(
    () => Object.values(selection).filter((v) => v.selected).length,
    [selection],
  );

  const toggleAllVisible = (flag: boolean) => {
    const next = { ...selection };
    for (const it of filtered) {
      next[it.sku] = {
        ...(next[it.sku] ?? { pegPrice: it.defaultPegPrice, bottlePrice: it.defaultBottlePrice }),
        selected: flag,
      };
    }
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 flex items-center gap-1.5 text-[13px] text-[var(--hos-ink-3)]">
          <Wine className="size-4 text-[var(--hos-gold)]" />
          Bhutan local (AWP) + Bhutan Duty Free drinks with bottle ml &amp; carton qty.
          <span className="font-mono font-semibold text-[var(--hos-ink)]">
            {selectedCount} / {BHUTAN_LIQUOR_CATALOG.length} selected
          </span>
        </p>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => toggleAllVisible(true)} className="rounded-lg border border-[var(--hos-line)] px-2.5 py-1 text-[11px] font-medium text-[var(--hos-ink)] hover:bg-[var(--hos-surface-2)]">
            Select all
          </button>
          <button type="button" onClick={() => toggleAllVisible(false)} className="rounded-lg border border-[var(--hos-line)] px-2.5 py-1 text-[11px] font-medium text-[var(--hos-ink-3)] hover:bg-[var(--hos-surface-2)]">
            Clear
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--hos-ink-3)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search K5, Druk 11000, Johnnie Walker, Chivas, Glenfiddich, Zumzin…"
          className="hos-input w-full !rounded-xl !min-h-10 !pl-9 !pr-3 !text-sm"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {LIQUOR_CATS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCat(c)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              cat === c
                ? "bg-[var(--hos-ink)] text-white"
                : "border border-[var(--hos-line)] bg-[var(--hos-surface)] text-[var(--hos-ink-3)] hover:text-[var(--hos-ink)]"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-1">
        {filtered.map((it) => {
          const st = selection[it.sku] ?? {
            selected: false,
            pegPrice: it.defaultPegPrice,
            bottlePrice: it.defaultBottlePrice,
          };
          return (
            <div
              key={it.sku}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                st.selected
                  ? "border-[var(--hos-emerald)]/50 bg-[var(--hos-emerald)]/5"
                  : "border-[var(--hos-line)] bg-[var(--hos-surface)]"
              }`}
            >
              <button
                type="button"
                onClick={() => onChange({ ...selection, [it.sku]: { ...st, selected: !st.selected } })}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${st.selected ? "border-[var(--hos-emerald)] bg-[var(--hos-emerald)] text-white" : "border-[var(--hos-line)]"}`}>
                  {st.selected && <Check className="size-3.5 stroke-[3]" />}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-[var(--hos-ink)]">{it.name}</div>
                  <div className="flex flex-wrap gap-x-2 text-[11px] text-[var(--hos-ink-3)]">
                    <span className="font-mono">{it.bottleMl} ml</span>
                    <span>· Carton: <strong className="font-mono">{it.bottlesPerCarton}</strong></span>
                    {it.pegMl ? <span>· Pour: <strong className="font-mono">{it.pegMl} ml</strong></span> : null}
                    <span className={it.origin.includes("Duty Free") ? "text-amber-700" : "text-emerald-700"}>
                      · {it.origin.includes("Duty Free") ? "Duty Free" : "Bhutan"}
                    </span>
                  </div>
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-2 text-[11px] text-[var(--hos-ink-3)]">
                {it.pegMl ? (
                  <label className="flex items-center gap-1">
                    Peg
                    <input
                      type="number"
                      min={0}
                      value={st.pegPrice ?? 0}
                      onChange={(e) =>
                        onChange({
                          ...selection,
                          [it.sku]: { ...st, pegPrice: Math.max(0, Number(e.target.value) || 0) },
                        })
                      }
                      className="hos-input !w-16 !rounded-lg !min-h-8 !px-2 !text-right font-mono !text-[12px]"
                    />
                  </label>
                ) : null}
                <label className="flex items-center gap-1">
                  Btl
                  <input
                    type="number"
                    min={0}
                    value={st.bottlePrice}
                    onChange={(e) =>
                      onChange({
                        ...selection,
                        [it.sku]: { ...st, bottlePrice: Math.max(0, Number(e.target.value) || 0) },
                      })
                    }
                    className="hos-input !w-20 !rounded-lg !min-h-8 !px-2 !text-right font-mono !text-[12px]"
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TravelAgentsStep({
  selection,
  onChange,
}: {
  selection: AgentSelection;
  onChange: (next: AgentSelection) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BHUTAN_TRAVEL_AGENTS_CATALOG.filter((it: MasterTravelAgent) => {
      if (filter !== "All" && it.country !== filter) return false;
      if (q && !`${it.name} ${it.code} ${it.phone} ${it.email} ${it.website}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [query, filter]);

  const selectedCount = useMemo(
    () => Object.values(selection).filter(Boolean).length,
    [selection],
  );

  const toggleAllVisible = (flag: boolean) => {
    const next = { ...selection };
    for (const it of filtered) {
      next[it.name] = flag;
    }
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 flex items-center gap-1.5 text-[13px] text-[var(--hos-ink-3)]">
          <Users className="size-4 text-[var(--hos-gold)]" />
          Pre-loaded Bhutan &amp; India travel agents with phone, email &amp; website.
          <span className="font-mono font-semibold text-[var(--hos-ink)]">
            {selectedCount} / {BHUTAN_TRAVEL_AGENTS_CATALOG.length} selected
          </span>
        </p>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => toggleAllVisible(true)} className="rounded-lg border border-[var(--hos-line)] px-2.5 py-1 text-[11px] font-medium text-[var(--hos-ink)] hover:bg-[var(--hos-surface-2)]">
            Select all
          </button>
          <button type="button" onClick={() => toggleAllVisible(false)} className="rounded-lg border border-[var(--hos-line)] px-2.5 py-1 text-[11px] font-medium text-[var(--hos-ink-3)] hover:bg-[var(--hos-surface-2)]">
            Clear
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--hos-ink-3)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Little Bhutan, Journey DMC, SOULTRIPS, phone, website…"
          className="hos-input w-full !rounded-xl !min-h-10 !pl-9 !pr-3 !text-sm"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {AGENT_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              filter === f
                ? "bg-[var(--hos-ink)] text-white"
                : "border border-[var(--hos-line)] bg-[var(--hos-surface)] text-[var(--hos-ink-3)] hover:text-[var(--hos-ink)]"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-1">
        {filtered.map((it) => {
          const checked = Boolean(selection[it.name]);
          return (
            <button
              key={it.name}
              type="button"
              onClick={() => onChange({ ...selection, [it.name]: !checked })}
              className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                checked
                  ? "border-[var(--hos-emerald)]/50 bg-[var(--hos-emerald)]/5"
                  : "border-[var(--hos-line)] bg-[var(--hos-surface)]"
              }`}
            >
              <span className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border ${checked ? "border-[var(--hos-emerald)] bg-[var(--hos-emerald)] text-white" : "border-[var(--hos-line)]"}`}>
                {checked && <Check className="size-3.5 stroke-[3]" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-[var(--hos-ink)]">{it.name}</span>
                  <span className="rounded bg-[var(--hos-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--hos-ink-3)]">{it.code}</span>
                  <span className="text-[10px] text-[var(--hos-ink-3)]">{it.country}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--hos-ink-3)]">
                  {it.phone ? (
                    <span className="inline-flex items-center gap-1"><Phone className="size-3" />{it.phone}</span>
                  ) : null}
                  {it.email ? (
                    <span className="inline-flex items-center gap-1"><Mail className="size-3" />{it.email}</span>
                  ) : null}
                  {it.website ? (
                    <span className="inline-flex items-center gap-1"><Globe className="size-3" />{it.website}</span>
                  ) : null}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
