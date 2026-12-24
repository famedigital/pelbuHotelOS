/**
 * Add a travel agent to this hotel: type to search the national agent library (Innora registry),
 * tap "Use" to link one, or "Add new agent" when they are not listed yet.
 */
import { Check, Search, UserPlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge, Button } from "@hos-v2/ui";
import { hydratePartnersRemote } from "../../lib/partners-remote";
import { useCommercialStore } from "../../lib/commercial-store";
import {
  adoptRegistry,
  searchRegistry,
  type HotelRegistryProfile,
} from "../../lib/registry-remote";
import { AddPanel } from "./RegistryDirectory";
import { RegistryBadge } from "./RegistryParts";

const PAGE = 40;

export function AgentAddModal({
  onClose,
  assignCardId,
}: {
  onClose: () => void;
  /** When opened from Rates Assign, link the new hotel agent to this card. */
  assignCardId?: string | null;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [rows, setRows] = useState<HotelRegistryProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adoptingId, setAdoptingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    void searchRegistry({ kind: "agent", q: debounced, limit: PAGE, offset: 0 }, ac.signal).then((res) => {
      if (ac.signal.aborted) return;
      setLoading(false);
      if (res.ok) {
        setRows(res.data.profiles);
        setTotal(res.data.total);
        setError(null);
      } else if (res.error !== "ABORTED") {
        setError(res.error);
        setRows([]);
        setTotal(0);
      }
    });
    return () => ac.abort();
  }, [debounced, reloadTick]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !creating) {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [creating, onClose]);

  const loadMore = () => {
    setLoading(true);
    void searchRegistry({ kind: "agent", q: debounced, limit: PAGE, offset: rows.length }).then((res) => {
      setLoading(false);
      if (!res.ok) {
        toast.error("Could not load more agents", { description: res.error });
        return;
      }
      setRows((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...res.data.profiles.filter((r) => !seen.has(r.id))];
      });
      setTotal(res.data.total);
    });
  };

  const linkAddedAgent = async (hotelAgentId: string | null, displayName: string) => {
    await hydratePartnersRemote();
    if (!assignCardId) return;
    const agents = useCommercialStore.getState().agents;
    const match =
      (hotelAgentId ? agents.find((a) => a.id === hotelAgentId) : undefined) ??
      agents.find((a) => a.name.trim().toLowerCase() === displayName.trim().toLowerCase());
    if (!match) {
      toast.error("Agent added, but this desk has not loaded them yet", {
        description: "Close and open Assign again, then tick the agent.",
      });
      return;
    }
    const linked = await useCommercialStore.getState().assignAgentRateCard(match.id, assignCardId);
    if (!linked.ok) {
      toast.error("Agent added, but the rate card was not linked", { description: linked.error });
      return;
    }
    toast.success(`${match.name} assigned to this rate card`);
  };

  const adopt = async (p: HotelRegistryProfile) => {
    setAdoptingId(p.id);
    const res = await adoptRegistry(p.id);
    setAdoptingId(null);
    if (!res.ok) {
      toast.error("Could not add agent", { description: res.error });
      return;
    }
    setRows((prev) => prev.map((r) => (r.id === p.id ? { ...r, hotelRowId: res.data.hotelRowId } : r)));
    toast.success(`${p.displayName} added to this hotel`);
    await linkAddedAgent(res.data.hotelRowId, p.displayName);
  };

  return (
    <div className="fixed inset-0 z-[125] flex items-end justify-center bg-black/40 p-0 sm:items-start sm:p-4 sm:pt-[8vh]" data-testid="agent-add-modal">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="relative flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[80vh] sm:rounded-2xl sm:pb-0">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hos-line)] px-4 py-3">
          <div>
            <strong className="text-sm text-[var(--hos-ink)]">Add travel agent</strong>
            <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
              {total} agents in the Innora library · type a name to find them
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>

        <div className="border-b border-[var(--hos-line)] px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--hos-ink-3)]" aria-hidden />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && q) {
                  e.stopPropagation();
                  e.preventDefault();
                  setQ("");
                }
              }}
              placeholder="Agency name, licence or phone…"
              className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-2.5 pl-8 pr-2 text-[16px] outline-none focus:border-[var(--hos-primary)] sm:text-sm"
              enterKeyHint="search"
              data-testid="agent-add-search"
            />
          </div>
        </div>

        <div className="hos-scrollbar-slim min-h-0 flex-1 overflow-auto">
          {error ? (
            <div className="flex items-center justify-between gap-2 p-4 text-xs text-[var(--hos-ruby)]">
              {error}
              <Button size="sm" variant="secondary" onClick={() => setReloadTick((n) => n + 1)}>
                Retry
              </Button>
            </div>
          ) : loading && rows.length === 0 ? (
            <div className="grid gap-2 p-4" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-[var(--hos-canvas-2)]" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="p-6 text-center text-sm text-[var(--hos-ink-3)]">
              No agent matches “{debounced}”.
            </div>
          ) : (
            <ul className="m-0 list-none p-0">
              {rows.map((p) => {
                const atHotel = Boolean(p.hotelRowId);
                return (
                  <li
                    key={p.id}
                    className="flex items-center gap-3 border-b border-[var(--hos-line)] px-4 py-2.5 last:border-b-0"
                    data-testid="agent-add-row"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="truncate text-sm text-[var(--hos-ink)]">{p.displayName}</strong>
                        <RegistryBadge badge={p.badge} />
                      </div>
                      <div className="truncate text-[11px] text-[var(--hos-ink-3)]">
                        {[p.licenseNo, p.contactPerson, p.phone].filter(Boolean).join(" · ") || "No contact on file"}
                      </div>
                    </div>
                    {atHotel ? (
                      <Badge tone="success">
                        <Check className="size-3.5" aria-hidden />
                        At this hotel
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={adoptingId === p.id || !p.bookable}
                        onClick={() => void adopt(p)}
                        data-testid="agent-add-use"
                      >
                        {adoptingId === p.id ? "Adding…" : p.bookable ? "Use" : "Blocked"}
                      </Button>
                    )}
                  </li>
                );
              })}
              {rows.length < total ? (
                <li className="p-3 text-center">
                  <Button size="sm" variant="ghost" disabled={loading} onClick={loadMore}>
                    {loading ? "Loading…" : `Show more (${total - rows.length} left)`}
                  </Button>
                </li>
              ) : null}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3">
          <span className="text-[11px] text-[var(--hos-ink-3)]">Not in the list?</span>
          <Button size="sm" onClick={() => setCreating(true)} data-testid="agent-add-new">
            <UserPlus className="size-4" aria-hidden />
            Add new agent{q.trim() ? ` “${q.trim()}”` : ""}
          </Button>
        </div>

        {creating ? (
          <AddPanel
            kind="agent"
            initialName={q}
            onClose={() => setCreating(false)}
            onDone={(profile) => {
              setCreating(false);
              setReloadTick((n) => n + 1);
              void linkAddedAgent(null, profile.displayName);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
