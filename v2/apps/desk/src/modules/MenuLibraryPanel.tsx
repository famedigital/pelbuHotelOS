/**
 * Bhutan menu library picker — tick predefined dishes / bar packs, adjust price, add in one go.
 * In-page panel (not a stacked Dialog). Server skips anything already on the menu.
 */
import { Check, Library, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge, Button, EmptyState } from "@hos-v2/ui";
import { newIdempotencyKey, runCommand } from "../lib/api";
import { formatNu } from "../lib/front-office-store";

type LibraryRow = {
  key: string;
  name: string;
  group: string;
  kind: "food" | "drink";
  category: string;
  station: string;
  netPrice: number;
  sellSize: "pek" | "bottle" | null;
  inventorySkuCode: string | null;
  veg: boolean | null;
  onMenu: boolean;
};

type Props = {
  onClose: () => void;
  onAdded: () => void;
};

type KindFilter = "all" | "food" | "drink";

export function MenuLibraryPanel({ onClose, onAdded }: Props) {
  const [pending, start] = useTransition();
  const [rows, setRows] = useState<LibraryRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kind, setKind] = useState<KindFilter>("all");
  const [group, setGroup] = useState("All");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    start(() => {
      void (async () => {
        const res = await runCommand<{ items: LibraryRow[] }>("menu.library", {
          idempotencyKey: newIdempotencyKey(),
        });
        if (!res.ok) {
          setLoadError(res.error);
          toast.error("Could not load menu library", { description: res.error });
          return;
        }
        setLoadError(null);
        setRows(res.data.items);
      })();
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(() => {
    const src = (rows ?? []).filter((r) => kind === "all" || r.kind === kind);
    return ["All", ...Array.from(new Set(src.map((r) => r.group)))];
  }, [rows, kind]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => {
      if (kind !== "all" && r.kind !== kind) return false;
      if (group !== "All" && r.group !== group) return false;
      return !needle || r.name.toLowerCase().includes(needle) || r.group.toLowerCase().includes(needle);
    });
  }, [rows, kind, group, q]);

  const notOnMenu = visible.filter((r) => !r.onMenu);
  const pickedKeys = Object.keys(picked);
  const onMenuCount = (rows ?? []).filter((r) => r.onMenu).length;

  const toggle = (r: LibraryRow) => {
    if (r.onMenu) return;
    setPicked((p) => {
      const next = { ...p };
      if (r.key in next) delete next[r.key];
      else next[r.key] = String(r.netPrice);
      return next;
    });
  };

  const pickAllVisible = () => {
    setPicked((p) => {
      const next = { ...p };
      for (const r of notOnMenu) if (!(r.key in next)) next[r.key] = String(r.netPrice);
      return next;
    });
  };

  const add = () => {
    const items: { key: string; netPrice: number }[] = [];
    for (const key of pickedKeys) {
      const price = Number(picked[key]);
      if (!Number.isFinite(price) || price <= 0) {
        const name = rows?.find((r) => r.key === key)?.name ?? key;
        toast.error("Price must be more than Nu 0", { description: name });
        return;
      }
      items.push({ key, netPrice: price });
    }
    if (items.length === 0) return;
    setSaving(true);
    start(() => {
      void (async () => {
        const res = await runCommand<{ added: number; skipped: number; names: string[] }>(
          "menu.addFromLibrary",
          { items, idempotencyKey: newIdempotencyKey() },
        );
        setSaving(false);
        if (!res.ok) {
          toast.error("Could not add items", { description: res.error });
          return;
        }
        toast.success(`${res.data.added} item${res.data.added === 1 ? "" : "s"} added to your menu`, {
          description:
            res.data.skipped > 0 ? `${res.data.skipped} already on the menu were skipped` : "Live on POS now",
        });
        setPicked({});
        load();
        onAdded();
      })();
    });
  };

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col gap-3 rounded-[inherit] bg-[var(--hos-canvas)] p-3"
      data-testid="menu-library-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Library className="size-4 text-[var(--hos-primary)]" aria-hidden />
            <h2 className="m-0 text-base font-extrabold text-[var(--hos-ink)]">Bhutan menu library</h2>
            {rows ? <Badge tone="teal">{onMenuCount} on your menu</Badge> : null}
          </div>
          <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
            Tick dishes and drinks, adjust the price if needed, then add. Not in the list? Close this and use “New
            item”.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close library"
          onClick={onClose}
          className="cursor-pointer rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2 text-[var(--hos-ink-2)]"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(["all", "food", "drink"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setKind(k);
              setGroup("All");
            }}
            className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold ${
              kind === k
                ? "bg-[var(--hos-ink)] text-[var(--hos-canvas)]"
                : "border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
            }`}
          >
            {k === "all" ? "All" : k === "food" ? "Food & café" : "Bar & drinks"}
          </button>
        ))}
        <select
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          className="rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs font-semibold"
          aria-label="Group"
        >
          {groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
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
          placeholder="Search library…"
          className="min-w-40 flex-1 rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs outline-none focus:border-[var(--hos-primary)]"
        />
      </div>

      {loadError ? (
        <EmptyState
          title="Menu library failed to load"
          description={loadError}
          action={
            <Button size="sm" onClick={() => load()}>
              Retry
            </Button>
          }
        />
      ) : rows === null ? (
        <div className="grid gap-2" aria-busy="true" aria-label="Loading menu library">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-11 animate-pulse rounded-lg bg-[var(--hos-cell)]" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState title="Nothing matches" description="Try another group or search word." />
      ) : (
        <div className="hos-scrollbar-slim min-h-0 flex-1 overflow-auto rounded-lg border border-[var(--hos-line)]">
          <ul className="m-0 list-none p-0">
            {visible.map((r) => {
              const on = r.key in picked;
              return (
                <li
                  key={r.key}
                  className={`flex items-center gap-3 border-b border-[var(--hos-line)] px-3 py-2 last:border-b-0 ${
                    r.onMenu ? "bg-[var(--hos-cell)] opacity-60" : "bg-[var(--hos-canvas)]"
                  }`}
                >
                  <button
                    type="button"
                    disabled={r.onMenu}
                    onClick={() => toggle(r)}
                    aria-pressed={on}
                    aria-label={r.onMenu ? `${r.name} is already on the menu` : `Select ${r.name}`}
                    data-testid={`menu-library-pick-${r.key}`}
                    className={`flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border disabled:cursor-default ${
                      on || r.onMenu
                        ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                        : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
                    }`}
                  >
                    {on || r.onMenu ? <Check className="size-4" aria-hidden /> : null}
                  </button>
                  <button
                    type="button"
                    disabled={r.onMenu}
                    onClick={() => toggle(r)}
                    className="min-w-0 flex-1 cursor-pointer text-left disabled:cursor-default"
                  >
                    <div className="truncate text-sm font-semibold text-[var(--hos-ink)]">
                      {r.name}
                      {r.sellSize ? (
                        <span className="ml-1 rounded bg-[var(--hos-primary)]/15 px-1 text-[9px] font-bold uppercase text-[var(--hos-primary)]">
                          {r.sellSize === "pek" ? "peg" : "bottle"}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-[var(--hos-ink-3)]">
                      {r.group}
                      {r.veg === true ? " · veg" : r.veg === false ? " · non-veg" : ""}
                      {r.onMenu ? " · already on your menu" : ""}
                    </div>
                  </button>
                  {on ? (
                    <label className="flex items-center gap-1 text-[11px] font-semibold text-[var(--hos-ink-3)]">
                      Nu
                      <input
                        inputMode="decimal"
                        value={picked[r.key]}
                        onChange={(e) => {
                          const v = e.target.value.replace(/[^0-9.]/g, "");
                          setPicked((p) => ({ ...p, [r.key]: v }));
                        }}
                        aria-label={`Price for ${r.name}`}
                        className="w-20 rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-right text-sm font-bold tabular-nums"
                      />
                    </label>
                  ) : (
                    <span className="hos-num shrink-0 text-sm font-bold tabular-nums text-[var(--hos-ink-2)]">
                      {formatNu(r.netPrice)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={notOnMenu.length === 0}
          onClick={pickAllVisible}
          className="!min-h-9"
        >
          Tick all shown ({notOnMenu.length})
        </Button>
        <div className="flex items-center gap-2">
          {pickedKeys.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setPicked({})} className="!min-h-9">
              Clear
            </Button>
          ) : null}
          <Button
            className="hos-btn-ink !min-h-10"
            disabled={pickedKeys.length === 0 || saving || pending}
            onClick={add}
            data-testid="menu-library-add"
          >
            {saving ? "Adding…" : `Add ${pickedKeys.length || ""} to menu`.replace("  ", " ")}
          </Button>
        </div>
      </div>
    </div>
  );
}
