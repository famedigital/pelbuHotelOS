import { MapPin, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { searchPropertyPlaces, osmPinEmbedUrl, type GeoPlaceHit } from "../../lib/geo-search";

type Props = {
  hotelName: string;
  near: string;
  placeName: string;
  lat: number | null;
  lng: number | null;
  onPin: (hit: GeoPlaceHit) => void;
  onOpenTwin: () => void;
};

export function PropertyPlaceSearch({ hotelName, near, placeName, lat, lng, onPin, onOpenTwin }: Props) {
  const listId = useId();
  const [query, setQuery] = useState(placeName || hotelName);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [hits, setHits] = useState<GeoPlaceHit[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "empty" | "error">("idle");
  const [error, setError] = useState("");
  const blurTimer = useRef<number | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStatus("loading");
      void searchPropertyPlaces(q, controller.signal, near).then((res) => {
        if (controller.signal.aborted) return;
        if (!res.ok) {
          if (res.error === "SEARCH_ABORTED") return;
          setHits([]);
          setStatus("error");
          setError(res.error);
          return;
        }
        setHits(res.places);
        setActive(0);
        setStatus(res.places.length === 0 ? "empty" : "idle");
        setOpen(true);
      });
    }, 450);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, near]);

  const pick = (hit: GeoPlaceHit) => {
    onPin(hit);
    setQuery(hit.label);
    setOpen(false);
    setHits([]);
  };

  return (
    <div className="grid gap-2">
      <label className="grid gap-1 text-xs font-semibold text-[var(--hos-ink-2)]">
        Find my property
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--hos-ink-3)]" />
          <input
            role="combobox"
            aria-expanded={open && hits.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            autoComplete="off"
            value={query}
            placeholder="Type the property name"
            data-testid="floor-map-place-search"
            className="min-h-10 w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-2 pl-8 pr-2.5 text-sm font-semibold text-[var(--hos-ink)]"
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              if (hits.length > 0) setOpen(true);
            }}
            onBlur={() => {
              blurTimer.current = window.setTimeout(() => setOpen(false), 120);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
                (e.target as HTMLInputElement).blur();
                return;
              }
              if (!open || hits.length === 0) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => (i + 1) % hits.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (i - 1 + hits.length) % hits.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                const hit = hits[active];
                if (hit) pick(hit);
              }
            }}
          />
          {open && (hits.length > 0 || status !== "idle") ? (
            <ul
              id={listId}
              role="listbox"
              className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] py-1 shadow-lg"
            >
              {status === "loading" ? (
                <li className="px-2.5 py-2 text-[11px] font-medium text-[var(--hos-ink-3)]">Searching places…</li>
              ) : null}
              {status === "empty" ? (
                <li className="px-2.5 py-2 text-[11px] font-medium text-[var(--hos-ink-3)]">
                  No place matched that name. Try the town or a shorter name.
                </li>
              ) : null}
              {status === "error" ? (
                <li className="px-2.5 py-2 text-[11px] font-medium text-[var(--hos-ruby)]">{error}</li>
              ) : null}
              {hits.map((hit, idx) => (
                <li key={hit.placeId} role="option" aria-selected={idx === active}>
                  <button
                    type="button"
                    className={`flex w-full items-start gap-2 px-2.5 py-2 text-left text-[12px] ${
                      idx === active
                        ? "bg-[color-mix(in_srgb,var(--hos-primary)_12%,transparent)] text-[var(--hos-ink)]"
                        : "text-[var(--hos-ink-2)]"
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(hit)}
                  >
                    <MapPin className="mt-0.5 size-3.5 shrink-0 text-[var(--hos-primary)]" />
                    <span>{hit.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </label>

      {lat != null && lng != null ? (
        <div className="overflow-hidden rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
          <div className="flex items-center justify-between gap-2 px-2.5 py-2">
            <p className="m-0 text-[11px] font-semibold text-[var(--hos-ink)]">
              Pinned · {placeName || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
            </p>
            <button
              type="button"
              className="rounded-md bg-[var(--hos-primary)] px-2 py-1 text-[11px] font-bold text-white"
              onClick={onOpenTwin}
            >
              Open 3D Twin
            </button>
          </div>
          <iframe
            title="Pinned property location"
            src={osmPinEmbedUrl(lat, lng)}
            className="h-44 w-full border-0"
            loading="lazy"
          />
        </div>
      ) : (
        <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
          Search the property name, pick the match, and the pin sets the 3D twin location.
        </p>
      )}
    </div>
  );
}
