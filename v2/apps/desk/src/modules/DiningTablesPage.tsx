import { useCallback, useEffect, useState, useTransition } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button, EmptyState, ModuleFrame } from "@hos-v2/ui";
import { newIdempotencyKey, runCommand, sessionPropertyId } from "../lib/api";
import { qrImageUrl, tableBadge } from "../lib/standee-print";
import "../styles/hospitality.css";

type FloorTable = {
  id: string;
  label: string;
  seats: number;
  status: string;
  qrToken: string | null;
  sortOrder: number;
};

export function DiningTablesPage() {
  const [, start] = useTransition();
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState("");
  const [seats, setSeats] = useState(4);

  const load = useCallback(() => {
    start(async () => {
      setLoading(true);
      const ensured = await runCommand<{ tables: FloorTable[] }>(
        "dining.ensureFloor",
        {
          propertyId: sessionPropertyId(),
          idempotencyKey: newIdempotencyKey(),
        },
      );
      setLoading(false);
      if (!ensured.ok) {
        toast.error(ensured.error || "Could not load floor");
        return;
      }
      setTables(ensured.data?.tables ?? []);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <ModuleFrame
      title="Restaurant tables"
      description="Floor · QR · standees — Gokora restaurant parity"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" asChild>
            <Link to="/menu">Menu</Link>
          </Button>
          <Button size="sm" variant="secondary" asChild>
            <Link to="/standees">Print standees</Link>
          </Button>
          <Button size="sm" className="hos-btn-ink" onClick={load}>
            Refresh floor
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <form
          className="flex flex-wrap items-end gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const name = label.trim();
            if (!name) return;
            start(async () => {
              const res = await runCommand("dining.upsertTable", {
                propertyId: sessionPropertyId(),
                label: name,
                seats,
                idempotencyKey: newIdempotencyKey(),
              });
              if (!res.ok) {
                toast.error(res.error || "Could not save table");
                return;
              }
              toast.success(`Table ${name} saved`);
              setLabel("");
              load();
            });
          }}
        >
          <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            New table
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="T-09"
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-semibold"
            />
          </label>
          <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            Seats
            <input
              type="number"
              min={1}
              max={40}
              value={seats}
              onChange={(e) => setSeats(Number(e.target.value) || 2)}
              className="w-20 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-bold tabular-nums"
            />
          </label>
          <Button type="submit" size="sm" className="hos-btn-ink !min-h-10">
            Add table
          </Button>
        </form>

        {loading && tables.length === 0 ? (
          <p className="text-sm text-[var(--hos-ink-3)]">Loading floor…</p>
        ) : tables.length === 0 ? (
          <EmptyState
            title="No tables"
            description="Ensure floor to seed Counter + T-01…T-08."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {tables.map((t) => {
              const guestUrl = t.qrToken ? `${origin}/t/${t.qrToken}` : "";
              return (
                <div
                  key={t.id}
                  className="flex flex-col gap-2 border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm text-[var(--hos-ink)]">
                      {tableBadge(t.label)}
                    </strong>
                    <span className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                      {t.seats}p · {t.status}
                    </span>
                  </div>
                  {guestUrl ? (
                    <img
                      src={qrImageUrl(guestUrl, 160)}
                      alt={`QR ${t.label}`}
                      className="mx-auto h-28 w-28 rounded-lg border border-[var(--hos-line)] bg-white p-1"
                    />
                  ) : (
                    <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-[var(--hos-line)] text-xs text-[var(--hos-ink-3)]">
                      No QR
                    </div>
                  )}
                  <p className="truncate font-mono text-[10px] text-[var(--hos-ink-3)]">
                    {guestUrl || "—"}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="!min-h-9 flex-1"
                      onClick={() => {
                        start(async () => {
                          const res = await runCommand<{
                            tableId: string;
                            qrToken: string;
                          }>("dining.ensureQr", {
                            propertyId: sessionPropertyId(),
                            tableId: t.id,
                            rotate: !t.qrToken,
                            idempotencyKey: newIdempotencyKey(),
                          });
                          if (!res.ok) {
                            toast.error(res.error || "QR failed");
                            return;
                          }
                          toast.success(
                            t.qrToken ? "QR ready" : "QR issued",
                          );
                          load();
                        });
                      }}
                    >
                      {t.qrToken ? "Refresh QR" : "Issue QR"}
                    </Button>
                    {guestUrl ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="!min-h-9"
                        onClick={() => {
                          void navigator.clipboard.writeText(guestUrl).then(
                            () => toast.success("Guest link copied"),
                            () => toast.error("Copy failed"),
                          );
                        }}
                      >
                        Copy
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModuleFrame>
  );
}
