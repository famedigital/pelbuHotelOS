/** Exact port of C:\GitHub\POS\components\hospitality\till-table-strip.tsx */
import type { OpenCheck, TableRow } from "../../lib/hospitality/types";

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

function elapsedHint(iso: string) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const mins = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h`;
}

export type TableServiceAlert = {
  tableId: string;
  kind: "water" | "waiter" | "bill";
};

export function TillTableStrip({
  tables,
  checks,
  activeTableId,
  deliveryEnabled,
  serviceAlerts = [],
  onOpenTable,
  onWalkIn,
  onTakeaway,
  onDelivery,
  onFloor,
}: {
  tables: TableRow[];
  checks: OpenCheck[];
  activeTableId?: string | null;
  deliveryEnabled?: boolean;
  serviceAlerts?: TableServiceAlert[];
  onOpenTable: (tableId: string) => void;
  onWalkIn: () => void;
  onTakeaway: () => void;
  onDelivery?: () => void;
  onFloor?: () => void;
}) {
  return (
    <div
      className="flex max-w-full flex-wrap items-center gap-1.5 border-b border-[var(--line)] bg-[var(--paper)] px-2 py-2"
      data-testid="floor-strip"
      data-hosp-pane="table-strip"
    >
      {onFloor ? (
        <button type="button" className="hosp-btn hosp-btn-line h-10 shrink-0 text-xs" onClick={onFloor}>
          Floor
        </button>
      ) : null}
      {tables.map((table) => {
        const open = checks.find((row) => row.tableId === table.id);
        const pendingN = open?.pendingCount ?? 0;
        const due = open
          ? open.lines
              .filter((l) => l.lineStatus === "approved")
              .reduce((s, l) => s + l.qty * l.priceNu, 0)
          : 0;
        const alert = serviceAlerts.find((a) => a.tableId === table.id);
        const active = activeTableId === table.id;
        const occupied = Boolean(open);
        const billAsk = alert?.kind === "bill" || table.status === "billed";
        const variant = active ? "hosp-btn-saffron" : occupied ? "hosp-btn-pine" : "hosp-btn-line";
        return (
          <button
            key={table.id}
            type="button"
            className={`hosp-btn ${variant} h-10 shrink-0 text-xs tabular-nums ${
              pendingN > 0 || alert?.kind === "waiter" || alert?.kind === "water"
                ? "animate-pulse border-[var(--saffron)]"
                : ""
            }`}
            data-testid={`table-${table.name}`}
            data-selected={active ? "1" : "0"}
            data-pending={pendingN > 0 ? "1" : "0"}
            data-status={billAsk ? "bill" : occupied ? "occupied" : "free"}
            onClick={() => onOpenTable(table.id)}
          >
            {table.name}
            {occupied && due > 0 ? ` · Nu ${money(due)}` : occupied ? "" : " · Free"}
            {open ? ` · ${elapsedHint(open.createdAt)}` : ""}
            {pendingN > 0 ? ` 🔔${pendingN}` : ""}
            {alert?.kind === "water" ? " 💧" : ""}
            {alert?.kind === "waiter" ? " 🔔" : ""}
            {billAsk ? " 🧾" : ""}
          </button>
        );
      })}
      <button
        type="button"
        className="hosp-btn hosp-btn-pine h-10 shrink-0 text-xs"
        data-testid="strip-walkin"
        onClick={onWalkIn}
      >
        + Walk-in
      </button>
      <button
        type="button"
        className="hosp-btn hosp-btn-line h-10 shrink-0 text-xs"
        data-testid="strip-takeaway"
        onClick={onTakeaway}
      >
        + Takeaway
      </button>
      {deliveryEnabled && onDelivery ? (
        <button
          type="button"
          className="hosp-btn hosp-btn-line h-10 shrink-0 text-xs"
          data-testid="header-channel-delivery"
          onClick={onDelivery}
        >
          + Delivery
        </button>
      ) : null}
    </div>
  );
}
