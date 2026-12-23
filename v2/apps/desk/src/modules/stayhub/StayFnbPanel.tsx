import { useState } from "react";
import { formatNu } from "../../lib/front-office-store";
import type { StayFnb, StayFnbOrder } from "../../lib/stay-logistics-remote";

const TENDER_LABEL: Record<string, string> = {
  room_charge: "Room charge",
  cash: "Cash",
  card: "Card",
  rma_qr: "QR",
  mbob: "mBoB",
  city_ledger: "City ledger",
  agent: "Agent",
};

/** Items of one POS order — used under a lump room-charge folio line and in the consumed list. */
export function FnbOrderItems({ order }: { order: StayFnbOrder }) {
  const live = order.items.filter((i) => !i.voided);
  if (live.length === 0) {
    return <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">No item lines recorded for this bill</p>;
  }
  return (
    <ul className="m-0 grid list-none gap-0.5 p-0">
      {live.map((i, idx) => (
        <li key={`${order.orderId}-${idx}`} className="flex items-baseline justify-between gap-2 text-[11px]">
          <span className="min-w-0 truncate text-[var(--hos-ink-2)]">
            <span className="font-mono tabular-nums text-[var(--hos-ink)]">{i.qty}×</span> {i.name}
          </span>
          <span className="shrink-0 font-mono tabular-nums text-[var(--hos-ink-3)]">{formatNu(i.lineNet)}</span>
        </li>
      ))}
    </ul>
  );
}

function orderWhen(o: StayFnbOrder): string {
  if (o.settledAt) {
    const d = new Date(o.settledAt);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    }
  }
  return o.businessDate ?? "";
}

export function StayFnbPanel({
  data,
  status,
  error,
  onReload,
}: {
  data: StayFnb | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  onReload: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const orders = data?.orders ?? [];

  return (
    <section
      className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-2"
      data-testid="stayhub-fnb-consumed"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
          F&amp;B consumed · POS (not meal plan)
        </p>
        <div className="flex items-center gap-2">
          {data && orders.length > 0 ? (
            <span className="font-mono text-[11px] tabular-nums text-[var(--hos-ink-2)]">
              {data.totals.items} items · {formatNu(data.totals.total)}
            </span>
          ) : null}
          <button
            type="button"
            className="text-[10px] font-medium text-[var(--hos-primary)] disabled:opacity-50"
            disabled={status === "loading"}
            onClick={onReload}
          >
            {status === "loading" ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {status === "loading" && !data ? (
        <div className="grid gap-1" aria-busy="true">
          <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--hos-canvas-2)]" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-[var(--hos-canvas-2)]" />
        </div>
      ) : null}

      {status === "error" ? (
        <p className="m-0 text-[11px] text-[var(--hos-ruby)]">Could not load POS bills — {error}</p>
      ) : null}

      {status === "ready" && orders.length === 0 ? (
        <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
          Nothing from the restaurant or bar charged to this stay yet.
        </p>
      ) : null}

      {orders.length > 0 ? (
        <ul className="m-0 grid list-none gap-1 p-0">
          {orders.map((o) => {
            const expanded = open === o.orderId;
            const itemCount = o.items.filter((i) => !i.voided).reduce((s, i) => s + i.qty, 0);
            return (
              <li key={o.orderId} className="rounded-lg border border-[var(--hos-line)] px-2 py-1.5">
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 text-left"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : o.orderId)}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] font-medium text-[var(--hos-ink)]">
                      {expanded ? "▾" : "▸"} {o.outletLabel} · #{o.orderId.slice(0, 8)}
                    </span>
                    <span className="block font-mono text-[10px] text-[var(--hos-ink-3)]">
                      {orderWhen(o)} · {itemCount} item{itemCount === 1 ? "" : "s"} ·{" "}
                      {o.tender ? (TENDER_LABEL[o.tender] ?? o.tender) : "—"}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[12px] font-semibold tabular-nums text-[var(--hos-ink)]">
                    {formatNu(o.total)}
                  </span>
                </button>
                {expanded ? (
                  <div className="mt-1.5 border-t border-[var(--hos-line)] pt-1.5">
                    <FnbOrderItems order={o} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
