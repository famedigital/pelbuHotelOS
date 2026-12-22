/** Exact port of C:\GitHub\POS\components\hospitality\live-floor.tsx */
import type { OpenCheck } from "../../lib/hospitality/types";

export type FloorTable = {
  id: string;
  name: string;
  seats: number;
  status: string;
};

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

function dueFor(check: OpenCheck | undefined) {
  if (!check) return 0;
  return check.lines
    .filter((line) => line.lineStatus === "approved")
    .reduce((sum, line) => sum + line.qty * line.priceNu, 0);
}

function minsOnTable(check: OpenCheck | undefined) {
  if (!check?.createdAt) return null;
  const t = Date.parse(check.createdAt);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 60_000));
}

function channelLabel(channel: string | undefined) {
  if (!channel || channel === "dine-in") return "Table";
  if (channel === "takeaway") return "Takeaway";
  if (channel === "delivery") return "Delivery";
  return channel;
}

export function floorGridCols(): number {
  if (typeof window === "undefined") return 4;
  const w = window.innerWidth;
  if (w >= 1280) return 5;
  if (w >= 768) return 4;
  if (w >= 640) return 3;
  return 2;
}

export function LiveFloor({
  tables,
  checks,
  selectedId,
  activeCheckId,
  onSelect,
  onOpen,
  channelCards,
}: {
  tables: FloorTable[];
  checks: OpenCheck[];
  selectedId: string | null;
  activeCheckId: string | null;
  onSelect: (tableId: string) => void;
  onOpen: (tableId: string) => void;
  channelCards?: {
    id: string;
    label: string;
    hint: string;
    selected: boolean;
    onPick: () => void;
  }[];
}) {
  return (
    <div
      data-testid="floor"
      data-live-floor="1"
      className="grid min-h-0 flex-1 auto-rows-fr content-start gap-3 overflow-auto p-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
    >
      {tables.map((table) => {
        const open = checks.find((row) => row.tableId === table.id);
        const pendingN = open?.pendingCount ?? 0;
        const due = dueFor(open);
        const mins = minsOnTable(open);
        const selected = selectedId === table.id;
        const active = activeCheckId != null && open?.id === activeCheckId;
        const occupied = Boolean(open);
        const preview = (open?.lines ?? [])
          .filter((l) => l.lineStatus !== "rejected")
          .slice(0, 2)
          .map((l) => l.name)
          .join(" · ");
        return (
          <button
            key={table.id}
            type="button"
            data-testid={`floor-cell-${table.name}`}
            data-selected={selected ? "1" : "0"}
            data-pending={pendingN > 0 ? "1" : "0"}
            data-occupied={occupied ? "1" : "0"}
            className={`group flex aspect-[5/4] min-h-[8.5rem] flex-col items-stretch justify-between border px-3.5 py-3 text-left transition-[box-shadow,background-color,border-color] duration-150 rounded-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--saffron)] ${
              pendingN > 0
                ? "border-[var(--saffron)] bg-[color-mix(in_srgb,var(--saffron)_16%,var(--paper))] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--saffron)_40%,transparent)]"
                : occupied
                  ? "border-[var(--pine)] bg-[color-mix(in_srgb,var(--pine)_8%,var(--paper))]"
                  : "border-[var(--line)] bg-[var(--paper)] hover:border-[color-mix(in_srgb,var(--pine)_35%,var(--line))]"
            } ${
              selected || active
                ? "ring-2 ring-[var(--saffron)] ring-offset-1 ring-offset-[var(--canvas)]"
                : ""
            }`}
            onClick={() => {
              onSelect(table.id);
              onOpen(table.id);
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-3xl font-semibold leading-none tracking-tight text-[var(--pine)]">
                {table.name}
              </span>
              {pendingN > 0 ? (
                <span className="rounded-none bg-[var(--saffron)]/20 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--saffron-ink)]">
                  Pending {pendingN}
                </span>
              ) : occupied ? (
                <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--pine)]/80">
                  {channelLabel(open?.channel)}
                </span>
              ) : (
                <span className="text-[10px] uppercase tracking-[0.12em] text-[var(--ink-mute)]">Free</span>
              )}
            </div>
            {preview ? (
              <p className="mt-2 line-clamp-2 text-xs leading-snug text-[var(--ink-mute)]">{preview}</p>
            ) : (
              <p className="mt-2 text-xs text-[var(--ink-mute)]">{table.seats} seats</p>
            )}
            <div className="mt-auto flex items-end justify-between gap-2 border-t border-[color-mix(in_srgb,var(--line)_70%,transparent)] pt-2.5">
              <span className="text-[11px] tabular-nums text-[var(--ink-mute)]">
                {mins != null ? `${mins} min` : occupied ? "—" : ""}
              </span>
              <span
                className={`tabular-nums text-base font-medium tracking-tight ${
                  occupied ? "text-[var(--ink)]" : "text-[var(--ink-mute)]"
                }`}
              >
                {occupied ? `Nu ${money(due)}` : "—"}
              </span>
            </div>
          </button>
        );
      })}
      {(channelCards ?? []).map((card) => (
        <button
          key={card.id}
          type="button"
          data-testid={card.id}
          data-selected={card.selected ? "1" : "0"}
          className={`flex aspect-[5/4] min-h-[8.5rem] flex-col justify-between border border-dashed border-[var(--pine)] bg-[color-mix(in_srgb,var(--pine)_5%,var(--paper))] px-3.5 py-3 text-left transition-[border-color,background-color] duration-150 rounded-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--saffron)] ${
            card.selected ? "ring-2 ring-[var(--saffron)] ring-offset-1 ring-offset-[var(--canvas)]" : ""
          }`}
          onClick={card.onPick}
        >
          <span className="text-2xl font-semibold leading-none text-[var(--pine)]">
            {card.label}
          </span>
          <span className="text-xs text-[var(--ink-mute)]">{card.hint}</span>
        </button>
      ))}
    </div>
  );
}
