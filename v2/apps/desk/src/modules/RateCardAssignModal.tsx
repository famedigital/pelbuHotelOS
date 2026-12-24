/**
 * Assign agents to a rate card — search, tick, save once.
 * An agent already on another card can still be ticked here; they keep the other cards.
 * Unticking removes only this card. The agent stays on any other linked cards.
 */
import { Check, Search, UserPlus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, EmptyState } from "@hos-v2/ui";
import { agentIsOnCard, agentOpenCardIds, assignBlockReason } from "../lib/rate-card-assign";
import { useCommercialStore, type Agent, type RateCardKind } from "../lib/commercial-store";

type CardRef = { id: string; code: string; name: string; kind?: RateCardKind };

export function RateCardAssignModal({
  card,
  onClose,
  onAddAgent,
}: {
  card: CardRef;
  onClose: () => void;
  onAddAgent: () => void;
}) {
  const agents = useCommercialStore((s) => s.agents);
  const rateCards = useCommercialStore((s) => s.rateCards);
  const agentLinks = useCommercialStore((s) => s.agentLinks);
  const assignAgentRateCard = useCommercialStore((s) => s.assignAgentRateCard);
  const active = useMemo(() => agents.filter((a) => a.active), [agents]);
  const cardKind = card.kind ?? rateCards.find((c) => c.id === card.id)?.kind ?? "custom";
  const initial = useMemo(
    () => new Set(active.filter((a) => agentIsOnCard(a.id, card.id, agentLinks)).map((a) => a.id)),
    [active, agentLinks, card.id],
  );
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initial));
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  const cardCode = (id: string | null | undefined) => rateCards.find((c) => c.id === id)?.code ?? "PUBLIC";
  const agentName = (id: string) => active.find((a) => a.id === id)?.name ?? id;

  const blockFor = (agentId: string) =>
    assignBlockReason({
      agentId,
      targetCardId: card.id,
      targetKind: cardKind,
      agentLinks,
      cardCode: (id) => cardCode(id),
      agentName,
    });

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = needle
      ? active.filter((a) => a.name.toLowerCase().includes(needle) || a.code.toLowerCase().includes(needle))
      : active;
    return [...rows].sort((a, b) => {
      const pa = picked.has(a.id) ? 0 : 1;
      const pb = picked.has(b.id) ? 0 : 1;
      return pa - pb || a.name.localeCompare(b.name);
    });
  }, [active, q, picked]);

  const toAdd = [...picked].filter((id) => !initial.has(id));
  const toRemove = [...initial].filter((id) => !picked.has(id));
  const dirty = toAdd.length + toRemove.length > 0;

  const toggle = (a: Agent) => {
    const blocked = blockFor(a.id);
    if (blocked && !picked.has(a.id)) {
      toast.error("Cannot assign this agent", { description: blocked });
      return;
    }
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(a.id)) next.delete(a.id);
      else next.add(a.id);
      return next;
    });
  };

  const save = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    const failures: string[] = [];
    for (const id of toAdd) {
      const blocked = blockFor(id);
      if (blocked) {
        failures.push(`${active.find((a) => a.id === id)?.name ?? id}: ${blocked}`);
        continue;
      }
      const res = await assignAgentRateCard(id, card.id);
      if (!res.ok) failures.push(`${active.find((a) => a.id === id)?.name ?? id}: ${res.error}`);
    }
    for (const id of toRemove) {
      const res = await assignAgentRateCard(id, card.id, { unlink: true });
      if (!res.ok) failures.push(`${active.find((a) => a.id === id)?.name ?? id}: ${res.error}`);
    }
    setSaving(false);
    const okCount = toAdd.length + toRemove.length - failures.length;
    if (failures.length > 0) {
      toast.error(`${failures.length} agent(s) not updated`, { description: failures.slice(0, 3).join(" · ") });
      if (okCount > 0) toast.success(`${okCount} agent(s) updated on ${card.code}`);
      return;
    }
    toast.success(`${card.code} agents saved`, {
      description: `${toAdd.length} added · ${toRemove.length} removed from this card`,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/40 p-0 sm:items-start sm:p-4 sm:pt-[8vh]" data-testid="ratecard-assign-modal">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={() => !saving && onClose()} />
      <div className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] shadow-2xl sm:max-h-[80vh] sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hos-line)] px-4 py-3">
          <div className="min-w-0">
            <strong className="text-sm text-[var(--hos-ink)]">Assign agents · {card.code}</strong>
            <p className="m-0 truncate text-[11px] text-[var(--hos-ink-3)]">
              {card.name} · agents can hold several cards · tick to add this card
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose} disabled={saving} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>

        {active.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No agents at this hotel yet"
              description="Add agents from the Innora agent library first, then assign them to this card."
              action={
                <Button size="sm" onClick={onAddAgent}>
                  <UserPlus className="size-4" aria-hidden />
                  Add agent
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-[var(--hos-line)] px-4 py-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--hos-ink-3)]" aria-hidden />
                <input
                  ref={inputRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && q) {
                      e.preventDefault();
                      e.stopPropagation();
                      setQ("");
                    }
                  }}
                  placeholder="Search agent name or code…"
                  className="min-h-11 w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-2 pl-8 pr-2 text-[16px] outline-none focus:border-[var(--hos-primary)] sm:min-h-0 sm:text-sm"
                  enterKeyHint="search"
                />
              </div>
              <Button size="sm" variant="ghost" className="!min-h-11 sm:!min-h-0" onClick={onAddAgent} disabled={saving} data-testid="ratecard-assign-new-agent">
                <UserPlus className="size-4" aria-hidden />
                New
              </Button>
            </div>
            <ul className="hos-scrollbar-slim m-0 min-h-0 flex-1 list-none overflow-auto p-0">
              {visible.length === 0 ? (
                <li className="p-6 text-center text-sm text-[var(--hos-ink-3)]">No agent matches “{q}”.</li>
              ) : (
                visible.map((a) => {
                  const on = picked.has(a.id);
                  const linkedIds = agentOpenCardIds(a.id, agentLinks);
                  const otherCodes = linkedIds.filter((id) => id !== card.id).map((id) => cardCode(id));
                  const blocked = blockFor(a.id);
                  const elsewhere =
                    linkedIds.length === 0
                      ? "Unlinked · PUBLIC rates"
                      : otherCodes.length > 0
                        ? `also ${otherCodes.join(" · ")}`
                        : null;
                  return (
                    <li key={a.id} className="border-b border-[var(--hos-line)] last:border-b-0">
                      <button
                        type="button"
                        onClick={() => toggle(a)}
                        aria-pressed={on}
                        disabled={Boolean(blocked && !on)}
                        className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--hos-cell)] disabled:cursor-not-allowed disabled:opacity-70"
                        data-testid="ratecard-assign-row"
                      >
                        <span
                          className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${
                            on
                              ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                              : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
                          }`}
                        >
                          {on ? <Check className="size-3.5" aria-hidden /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[var(--hos-ink)]">{a.name}</span>
                          <span className="block truncate font-mono text-[11px] text-[var(--hos-ink-3)]">{a.code}</span>
                        </span>
                        {elsewhere ? <Badge tone="default">{elsewhere}</Badge> : null}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
            <div className="flex items-center justify-between gap-2 border-t border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <span className="text-[11px] text-[var(--hos-ink-3)]">
                {picked.size} selected
                {dirty ? ` · ${toAdd.length} to add · ${toRemove.length} to remove` : ""}
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" className="!min-h-11 sm:!min-h-0" onClick={onClose} disabled={saving}>
                  Cancel
                </Button>
                <Button size="sm" className="hos-btn-ink !min-h-11 sm:!min-h-0" disabled={!dirty || saving} onClick={() => void save()} data-testid="ratecard-assign-save">
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
