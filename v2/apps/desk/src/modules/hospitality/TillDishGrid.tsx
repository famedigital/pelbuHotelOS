/** Exact port of C:\GitHub\POS\components\hospitality\till-dish-grid.tsx */
import { useMemo, useRef, type RefObject } from "react";
import type { MenuRow } from "../../lib/hospitality/types";

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

export function TillDishGrid({
  menu,
  query,
  category,
  focusIndex,
  disabled,
  onQueryChange,
  onCategoryChange,
  onFocusChange,
  onPick,
  searchRef,
}: {
  menu: MenuRow[];
  query: string;
  category: string;
  focusIndex: number;
  disabled?: boolean;
  onQueryChange: (q: string) => void;
  onCategoryChange: (cat: string) => void;
  onFocusChange: (i: number) => void;
  onPick: (item: MenuRow) => void;
  searchRef?: RefObject<HTMLInputElement | null>;
}) {
  const localRef = useRef<HTMLInputElement>(null);
  const inputRef = searchRef ?? localRef;

  const available = useMemo(() => menu.filter((item) => item.available), [menu]);
  const categories = useMemo(() => {
    const set = new Set(available.map((item) => item.category));
    return ["All", ...[...set].sort((a, b) => a.localeCompare(b))];
  }, [available]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      available.filter((item) => {
        if (category !== "All" && item.category !== category) return false;
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.nameDz || "").toLowerCase().includes(q) ||
          (item.barcode || "").toLowerCase().includes(q)
        );
      }),
    [available, category, q],
  );

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-[var(--line)] bg-[var(--paper)]"
      data-testid="hosp-dish-grid"
      data-hosp-pane="dish-grid"
    >
      <div className="border-b border-[var(--line)] px-3 py-2">
        <label className="block">
          <span className="sr-only">Find a dish</span>
          <input
            ref={inputRef}
            data-testid="hosp-dish-search"
            aria-label="Find dish · Ctrl+K"
            placeholder="Find dish or scan barcode · Ctrl+K"
            disabled={disabled}
            className="h-11 w-full border border-[var(--line)] bg-[var(--canvas)] px-3 text-base text-[var(--ink)] outline-none focus:border-[var(--pine)]"
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              onFocusChange(0);
            }}
          />
        </label>
        <div
          className="mt-2 flex gap-1 overflow-x-auto pb-1"
          data-testid="hosp-category-chips"
          role="tablist"
          aria-label="Menu categories"
        >
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              data-testid={`cat-${cat.toLowerCase().replace(/\s+/g, "-")}`}
              className={`h-9 shrink-0 border px-3 text-xs font-medium tracking-wide cursor-pointer ${
                category === cat
                  ? "border-[var(--pine)] bg-[var(--pine)] text-white"
                  : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink-mute)] hover:border-[var(--pine)]"
              }`}
              onClick={() => {
                onCategoryChange(cat);
                onFocusChange(0);
              }}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3" data-testid="hosp-menu-grid">
        {filtered.length === 0 ? (
          <p className="text-sm text-[var(--ink-mute)]">
            {available.length === 0 ? "No dishes on this counter yet." : "No dish matches that search."}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {filtered.map((item, idx) => {
              const pick = focusIndex === idx;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  className={`hosp-btn ${
                    pick ? "hosp-btn-saffron" : "hosp-btn-line"
                  } h-auto min-h-16 w-full flex-col items-start justify-between gap-0.5 px-3 py-2 text-left`}
                  data-testid={`dish-${item.name.toLowerCase().replace(/\s+/g, "-")}`}
                  data-pick={pick ? "1" : "0"}
                  onMouseEnter={() => onFocusChange(idx)}
                  onClick={() => {
                    onFocusChange(idx);
                    onPick(item);
                  }}
                >
                  <span className="font-medium leading-snug text-sm">{item.name}</span>
                  <span className="flex w-full items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`uppercase tracking-wide ${
                        item.station === "bar" ? "text-[var(--saffron-ink)] font-semibold" : "text-[var(--pine)]"
                      }`}
                    >
                      {item.station === "bar" ? "Bar" : "Kitchen"}
                      {item.stockLabel ? ` · ${item.stockLabel}` : ""}
                    </span>
                    <span className="tabular-nums text-[var(--ink)] font-medium">Nu {money(item.priceNu)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

/** Flat list used by keyboard nav — same filter as grid. */
export function flatDishList(menu: MenuRow[], query: string, category: string) {
  const q = query.trim().toLowerCase();
  return menu.filter((item) => {
    if (!item.available) return false;
    if (category !== "All" && item.category !== category) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.nameDz || "").toLowerCase().includes(q) ||
      (item.barcode || "").toLowerCase().includes(q)
    );
  });
}
