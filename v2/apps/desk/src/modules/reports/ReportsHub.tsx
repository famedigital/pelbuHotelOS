import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Button, EmptyState, GlassPanel, useIsPhone } from "@hos-v2/ui";
import { REPORT_CATEGORY_LABEL, type ReportCatalogEntry, type ReportCategory } from "@hos-v2/domain/reports";
import { fetchReportsCatalog, type ReportsCatalog } from "../../lib/reports/reports-api";
import { initialViewState, ReportViewer, type ReportViewState } from "./ReportViewer";
import { NightAuditPackBar } from "./NightAuditPackBar";

const FAV_KEY = "hos.v2.reports.favourites";
const CATEGORY_ORDER: ReportCategory[] = ["daily", "revenue", "ledgers", "accounting", "tax", "fnb", "stock"];

function readFavourites(): string[] {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch (err) {
    console.warn("[reports] favourites unreadable, resetting", err);
    return [];
  }
}

function writeFavourites(ids: string[]) {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(ids));
  } catch (err) {
    console.warn("[reports] favourites not saved", err);
  }
}

function CatalogItem({
  entry,
  active,
  favourite,
  onPick,
}: {
  entry: ReportCatalogEntry;
  active: boolean;
  favourite: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      data-testid={`report-item-${entry.id}`}
      aria-current={active ? "true" : undefined}
      className={`mb-1 w-full rounded-xl border px-3 py-2 text-left ${
        active
          ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_10%,var(--hos-cell))]"
          : "border-[var(--hos-line)] bg-[var(--hos-cell)] hover:border-[color-mix(in_srgb,var(--hos-primary)_40%,var(--hos-line))]"
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hos-ink)]">
        {favourite ? <span className="text-[var(--hos-brass)]">★</span> : null}
        <span className="truncate">{entry.title}</span>
      </div>
      <div className="line-clamp-2 text-[10.5px] leading-snug text-[var(--hos-ink-3)]">{entry.description}</div>
    </button>
  );
}

export function ReportsHub() {
  const [params, setParams] = useSearchParams();
  const isPhone = useIsPhone();
  const [catalog, setCatalog] = useState<ReportsCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [favourites, setFavourites] = useState<string[]>(readFavourites);
  const [views, setViews] = useState<Record<string, ReportViewState>>({});

  const selectedId = params.get("report");

  const loadCatalog = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    void fetchReportsCatalog(signal).then((res) => {
      if (signal?.aborted) return;
      setLoading(false);
      if (!res.ok) {
        if (res.error === "ABORTED") return;
        const message =
          res.error === "DATABASE_REQUIRED"
            ? "Reports need the hotel database"
            : res.error;
        setError(message);
        toast.error("Reports unavailable", { description: message });
        return;
      }
      setCatalog(res.data);
    });
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    loadCatalog(ctrl.signal);
    return () => ctrl.abort();
  }, [loadCatalog]);

  const pick = useCallback(
    (id: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (id) next.set("report", id);
          else next.delete("report");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const selected = useMemo(
    () => catalog?.reports.find((r) => r.id === selectedId) ?? null,
    [catalog, selectedId],
  );

  const viewState = useMemo(
    () => (selected && catalog ? (views[selected.id] ?? initialViewState(selected, catalog.businessDate)) : null),
    [selected, catalog, views],
  );

  useEffect(() => {
    if (!catalog || isPhone) return;
    if (!selected) {
      const first = catalog.reports.find((r) => favourites.includes(r.id)) ?? catalog.reports[0];
      if (first) pick(first.id);
    }
  }, [catalog, selected, favourites, isPhone, pick]);

  const toggleFavourite = (id: string) => {
    setFavourites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      writeFavourites(next);
      return next;
    });
  };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (catalog?.reports ?? []).filter(
      (r) => !q || r.title.toLowerCase().includes(q) || r.description.toLowerCase().includes(q),
    );
    const favs = list.filter((r) => favourites.includes(r.id));
    const byCat = CATEGORY_ORDER.map((c) => ({
      key: c,
      label: REPORT_CATEGORY_LABEL[c],
      items: list.filter((r) => r.category === c),
    })).filter((g) => g.items.length > 0);
    return favs.length > 0 && !q ? [{ key: "favourites", label: "Favourites", items: favs }, ...byCat] : byCat;
  }, [catalog, query, favourites]);

  if (loading && !catalog) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[300px_1fr]" aria-busy="true">
        <div className="h-[520px] animate-pulse rounded-2xl bg-[color-mix(in_srgb,var(--hos-ink)_7%,transparent)]" />
        <div className="h-[520px] animate-pulse rounded-2xl bg-[color-mix(in_srgb,var(--hos-ink)_7%,transparent)]" />
      </div>
    );
  }

  if (error || !catalog) {
    return (
      <EmptyState
        title="Reports could not load"
        description={error ?? "No catalogue returned"}
        action={
          <Button size="sm" onClick={() => loadCatalog()}>
            Try again
          </Button>
        }
      />
    );
  }

  if (catalog.reports.length === 0) {
    return (
      <EmptyState
        title="No reports for your role"
        description="Ask the general manager or owner to grant report access for this property."
      />
    );
  }

  const showCatalog = !isPhone || !selected;
  const showViewer = !!selected && !!viewState;

  const canPack = catalog.reports.some((r) => r.id === "manager_flash");

  return (
    <div className="flex flex-col gap-3">
      {canPack ? <NightAuditPackBar businessDate={catalog.businessDate} /> : null}
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[300px_minmax(0,1fr)]" data-testid="reports-hub">
      {showCatalog ? (
        <GlassPanel className="flex max-h-[calc(100vh-180px)] flex-col p-2.5 lg:sticky lg:top-2">
          <div className="px-1 pb-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder={`Search ${catalog.reports.length} reports`}
              aria-label="Search reports"
              className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1.5 text-xs text-[var(--hos-ink)]"
              data-testid="reports-search"
            />
            <p className="m-0 mt-1.5 text-[10.5px] text-[var(--hos-ink-3)]">
              Business date <span className="hos-num font-semibold text-[var(--hos-ink-2)]">{catalog.businessDate}</span>
              {catalog.property.tpn ? ` · TPN ${catalog.property.tpn}` : ""}
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-1">
            {groups.length === 0 ? (
              <p className="px-1 text-xs text-[var(--hos-ink-3)]">No report matches “{query}”.</p>
            ) : (
              groups.map((g) => (
                <section key={g.key} className="mb-2">
                  <h3 className="m-0 mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-[var(--hos-ink-3)]">
                    {g.label}
                  </h3>
                  {g.items.map((r) => (
                    <CatalogItem
                      key={`${g.key}-${r.id}`}
                      entry={r}
                      active={r.id === selected?.id}
                      favourite={favourites.includes(r.id)}
                      onPick={() => pick(r.id)}
                    />
                  ))}
                </section>
              ))
            )}
          </div>
        </GlassPanel>
      ) : null}

      {showViewer && selected && viewState ? (
        <div className="min-w-0">
          {isPhone ? (
            <Button size="sm" variant="secondary" className="mb-2" onClick={() => pick(null)}>
              ← All reports
            </Button>
          ) : null}
          <ReportViewer
            entry={selected}
            businessDate={catalog.businessDate}
            state={viewState}
            onStateChange={(next) => setViews((v) => ({ ...v, [selected.id]: next }))}
            favourite={favourites.includes(selected.id)}
            onToggleFavourite={() => toggleFavourite(selected.id)}
          />
        </div>
      ) : null}
    </div>
    </div>
  );
}
