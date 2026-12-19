import { useEffect, useRef } from "react";
import { apiAbsoluteUrl, sessionBearer } from "./api";

/**
 * Lightweight catalog revision poller (adapted from GoKora's /api/v2/catalog/rev).
 * Polls once every `intervalMs` (default 15s) only while the tab is visible and
 * invokes `onChange` when the property's monotonic `catalog_rev` advances.
 */
export function useCatalogRevPoll(
  propertyId: string | null | undefined,
  onChange: (rev: number) => void,
  intervalMs = 15_000,
): void {
  const lastRevRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    lastRevRef.current = null;
    if (!propertyId) return;
    let cancelled = false;

    const tick = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      const token = sessionBearer();
      if (!token) return;
      try {
        const res = await fetch(apiAbsoluteUrl(`/v1/catalog/rev?propertyId=${encodeURIComponent(propertyId)}`), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { ok?: boolean; catalogRev?: number };
        if (typeof body.catalogRev !== "number") return;
        if (lastRevRef.current !== null && body.catalogRev !== lastRevRef.current) {
          onChangeRef.current(body.catalogRev);
        }
        lastRevRef.current = body.catalogRev;
      } catch {
        /* transient network blip — retry on next interval */
      }
    };

    void tick();
    const id = window.setInterval(() => void tick(), intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [propertyId, intervalMs]);
}
