/**
 * Exact port of C:\GitHub\POS\components\hospitality\kitchen.tsx
 * Wired to Hotel OS v2 (useFnbStore: kots, bumpKot, recallKot).
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useFnbStore } from "../lib/fnb-store";
import "../styles/hospitality.css";

function ageMinutes(ts: number) {
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.round((Date.now() - ts) / 60000));
}

export function KdsPage() {
  const kots = useFnbStore((s) => s.kots);
  const bumpKot = useFnbStore((s) => s.bumpKot);
  const recallKot = useFnbStore((s) => s.recallKot);
  const hydrateCatalog = useFnbStore((s) => s.hydrateCatalog);

  const [station, setStation] = useState<"all" | "kitchen" | "bar">("all");
  const [showDone, setShowDone] = useState(false);
  const [note, setNote] = useState("");
  const [, setTick] = useState(0);

  useEffect(() => {
    void hydrateCatalog();
  }, [hydrateCatalog]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const shown = useMemo(
    () =>
      kots.filter((row) => {
        if (!showDone && row.status === "bumped") return false;
        if (station === "all") return true;
        return station === "bar" ? row.station === "bar" : row.station !== "bar";
      }),
    [kots, station, showDone],
  );

  function bump(id: string) {
    void bumpKot(id).then((res) => {
      if (!res.ok) {
        setNote(res.error);
        toast.error(res.error);
      } else {
        setNote("");
        toast.success("Ticket bumped");
      }
    });
  }

  function recall(id: string) {
    void recallKot(id).then((res) => {
      if (!res.ok) {
        setNote(res.error);
        toast.error(res.error);
      } else {
        setNote("");
        toast.success("Ticket recalled");
      }
    });
  }

  return (
    <div className="hosp-scope flex h-full min-h-screen flex-col" data-testid="hosp-kds">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--paper)] px-3 py-2.5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-mute)]">
            Hospitality
          </p>
          <h1 className="text-xl font-semibold leading-tight text-[var(--pine)]">
            Kitchen Pass
          </h1>
          <p className="text-xs text-[var(--ink-mute)]">
            Bump a ticket. Prices stay off this screen.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Link to="/pos" className="hosp-btn hosp-btn-pine h-10 text-xs">
            ← POS Till
          </Link>
          <Link to="/desk" className="hosp-btn hosp-btn-line h-10 text-xs">
            Desk
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--paper)] px-3 py-2">
        <div className="flex flex-wrap gap-1.5">
          {(["all", "kitchen", "bar"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className={`hosp-btn h-9 text-xs ${station === key ? "hosp-btn-saffron" : "hosp-btn-line"}`}
              data-testid={`kot-filter-${key}`}
              onClick={() => setStation(key)}
            >
              {key === "all" ? "All" : key === "bar" ? "Bar (BOT)" : "Kitchen (KOT)"}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`hosp-btn h-9 text-xs ${showDone ? "hosp-btn-pine" : "hosp-btn-line"}`}
          onClick={() => setShowDone((v) => !v)}
        >
          {showDone ? "Showing served" : "Show served"}
        </button>
      </div>

      <div className="grid min-h-0 flex-1 content-start gap-2 overflow-auto p-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.length === 0 ? (
          <p className="text-sm text-[var(--ink-mute)]">No KOT tickets.</p>
        ) : (
          shown.map((row) => (
            <article
              key={row.id}
              data-testid="kot-card"
              data-station={row.station}
              className="grid gap-2 border border-[var(--line)] bg-[var(--paper)] p-3"
            >
              <p className="text-xs uppercase tracking-wide text-[var(--ink-mute)] tabular-nums">
                {row.tableLabel || "Counter"} · {row.station === "bar" ? "BOT" : "KOT"} · {row.status}
                {row.createdAt ? ` · ${ageMinutes(row.createdAt)} min` : ""}
              </p>
              <p className="text-lg font-medium text-[var(--ink)]">
                {row.lines
                  .map((l) => `${l.qty}x ${l.name}${l.note ? ` (${l.note})` : ""}`)
                  .join(" · ")}
              </p>
              <div className="flex gap-2">
                {row.status !== "bumped" ? (
                  <button
                    type="button"
                    className="hosp-btn hosp-btn-saffron h-10 text-xs"
                    onClick={() => bump(row.id)}
                  >
                    Done
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hosp-btn hosp-btn-line h-10 text-xs"
                    onClick={() => recall(row.id)}
                  >
                    Recall
                  </button>
                )}
              </div>
            </article>
          ))
        )}
      </div>
      {note ? <p className="px-3 pb-2 text-sm text-[var(--danger)]">{note}</p> : null}
    </div>
  );
}
