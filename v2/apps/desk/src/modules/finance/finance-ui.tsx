import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { exportCsv } from "../../lib/finance-reports";

export function nu(n: number): string {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const sign = v < 0 ? "−" : "";
  return `${sign}Nu. ${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type Loaded<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
};

/** Server read with stale-response guard; errors surface to the caller, never swallowed. */
export function useServerData<T>(load: () => Promise<T>, deps: ReadonlyArray<unknown>): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    loadRef
      .current()
      .then((d) => {
        if (mine === seq.current) setData(d);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[finance] load failed", { err: msg });
        if (mine === seq.current) setError(readableError(msg));
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

function readableError(raw: string): string {
  try {
    const body = JSON.parse(raw) as { error?: string };
    if (body.error) return body.error;
  } catch {
    return raw.slice(0, 200);
  }
  return raw.slice(0, 200);
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-7 animate-pulse rounded-lg bg-[rgba(15,23,42,0.06)]" />
      ))}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--hos-ruby)] bg-[rgba(239,68,68,0.06)] px-3 py-2 text-xs">
      <span className="text-[var(--hos-ruby)]">{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-lg border border-[var(--hos-line)] px-2 py-1 font-semibold text-[var(--hos-ink-2)]"
      >
        Retry
      </button>
    </div>
  );
}

export function Kpi({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" | "warn" }) {
  const color =
    tone === "good"
      ? "text-[var(--hos-emerald)]"
      : tone === "bad"
        ? "text-[var(--hos-ruby)]"
        : tone === "warn"
          ? "text-[var(--hos-brass)]"
          : "text-[var(--hos-ink)]";
  return (
    <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5">
      <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--hos-ink-3)]">{label}</div>
      <div className={`mt-1 font-mono text-base font-bold tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

export function TableShell({ children, minWidth = 720 }: { children: ReactNode; minWidth?: number }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
      <table className="w-full text-left text-xs" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export const TH = "px-3 py-2 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--hos-ink-3)]";
export const TD = "px-3 py-2";

export function csv(filename: string, headers: string[], rows: (string | number)[][]) {
  return exportCsv(
    filename,
    headers,
    rows.map((r) => r.map((c) => String(c))),
  );
}

export const FIELD =
  "w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-2 text-xs text-[var(--hos-ink)]";
export const LABEL = "grid gap-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--hos-ink-3)]";
