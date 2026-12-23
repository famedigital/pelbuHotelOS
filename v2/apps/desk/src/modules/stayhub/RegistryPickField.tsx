import { useEffect, useRef, useState } from "react";
import { searchRegistry, type HotelRegistryProfile } from "../../lib/registry-remote";

type Kind = "guide" | "driver" | "vehicle";

export const FIELD_CLASS =
  "w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1.5 text-[12px] text-[var(--hos-ink)] disabled:opacity-60";

/** Typeahead over the national registry. The list renders inside the sheet (absolute), never as a dialog. */
export function RegistryPickField({
  kind,
  label,
  value,
  linked,
  disabled,
  onText,
  onPick,
  testId,
}: {
  testId?: string;
  kind: Kind;
  label: string;
  value: string;
  linked: boolean;
  disabled?: boolean;
  onText: (v: string) => void;
  onPick: (p: HotelRegistryProfile) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<HotelRegistryProfile[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const q = value.trim();
    if (q.length < 2) {
      setHits([]);
      setError(null);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      setLoading(true);
      void searchRegistry({ kind, q, limit: 8 }, ctrl.signal).then((res) => {
        if (ctrl.signal.aborted) return;
        setLoading(false);
        if (!res.ok) {
          if (res.error !== "ABORTED") setError(res.error);
          return;
        }
        setError(null);
        setHits(res.data.profiles.filter((p) => p.status !== "suspended" && p.status !== "rejected"));
        setActive(0);
      });
    }, 250);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [kind, open, value]);

  const pick = (p: HotelRegistryProfile) => {
    onPick(p);
    setOpen(false);
  };

  return (
    <label className="relative block">
      <span className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
        {label}
        {linked ? (
          <span className="rounded bg-[color-mix(in_srgb,var(--hos-emerald)_14%,transparent)] px-1 text-[9px] font-semibold normal-case tracking-normal text-[var(--hos-emerald)]">
            registry
          </span>
        ) : null}
      </span>
      <input
        ref={inputRef}
        data-testid={testId}
        type="text"
        value={value}
        disabled={disabled}
        autoComplete="off"
        placeholder={kind === "vehicle" ? "Search plate or name" : "Search name or licence"}
        className={FIELD_CLASS}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(e) => {
          onText(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
            inputRef.current?.blur();
            return;
          }
          if (!open || hits.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(hits.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const hit = hits[active];
            if (hit) pick(hit);
          }
        }}
      />
      {open && (hits.length > 0 || loading || error) ? (
        <div
          role="listbox"
          className="absolute left-0 top-full z-20 mt-1 max-h-64 w-max min-w-full max-w-[min(22rem,90vw)] overflow-auto rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] shadow-lg"
        >
          {loading && hits.length === 0 ? (
            <p className="m-0 px-2.5 py-2 text-[11px] text-[var(--hos-ink-3)]">Searching…</p>
          ) : null}
          {error ? <p className="m-0 px-2.5 py-2 text-[11px] text-[var(--hos-ruby)]">{error}</p> : null}
          {hits.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
              className={`flex w-full flex-col gap-0.5 border-b border-[var(--hos-line)] px-2.5 py-1.5 text-left last:border-b-0 ${
                i === active ? "bg-[color-mix(in_srgb,var(--hos-primary)_10%,transparent)]" : ""
              }`}
            >
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--hos-ink)]">
                <span className="min-w-0 break-words">
                  {kind === "vehicle" ? p.plate || p.displayName : p.displayName}
                </span>
                {p.badge.tone === "verified" ? (
                  <span className="shrink-0 text-[10px] text-[var(--hos-emerald)]" aria-label="verified">
                    ✓
                  </span>
                ) : null}
              </span>
              <span className="flex flex-wrap gap-x-2 font-mono text-[10px] text-[var(--hos-ink-2)]">
                {(kind === "vehicle"
                  ? [p.model, p.seats ? `${p.seats} seats` : null, p.phone]
                  : [p.licenseNo, p.phone]
                )
                  .filter(Boolean)
                  .map((part) => (
                    <span key={part}>{part}</span>
                  ))}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </label>
  );
}
