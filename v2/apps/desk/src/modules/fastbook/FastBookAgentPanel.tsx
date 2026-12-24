/**
 * In-sheet "add tour operator" step for FastBook: find in the Innora agent library or register
 * a new agency, then link its rate card — all without leaving the booking.
 * Rendered absolute inside FastBook (never a stacked Dialog) so it cannot orphan the parent sheet.
 */
import { ArrowLeft, Check, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AGENT_MARKETS, type AgentMarket } from "@hos-v2/domain";
import { Button } from "@hos-v2/ui";
import { newIdempotencyKey } from "../../lib/api";
import {
  rateCardCloneLabel,
  rateCardCloneSources,
  useCommercialStore,
} from "../../lib/commercial-store";
import { hydratePartnersRemote } from "../../lib/partners-remote";
import { agentCardCode } from "../../lib/agent-picker";
import {
  adoptRegistry,
  searchRegistry,
  submitRegistry,
  type HotelRegistryProfile,
  type RegistryDuplicate,
} from "../../lib/registry-remote";

const MARKET_LABEL: Record<AgentMarket, string> = {
  bhutan: "Bhutan",
  jaigaon: "Jaigaon",
  india: "India",
};

const MATCH_REASON: Record<RegistryDuplicate["reason"], string> = {
  licence: "licence number",
  plate: "plate",
  email: "email",
  phone: "phone",
  name: "agency name",
};

const NEW_CARD = "__new";

const inputCls =
  "w-full rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-[16px] text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)] md:text-[13px]";

type Step =
  | { step: "form" }
  | { step: "confirm"; matches: RegistryDuplicate[] }
  | { step: "rate"; agentId: string; agentName: string };

export type FastBookAgentDone = { agentId: string; rateCardId: string | null };

export function FastBookAgentPanel({
  initialName,
  onClose,
  onDone,
}: {
  initialName: string;
  onClose: () => void;
  /** Agent is at the hotel; rateCardId is the linked card (null = not linked, PUBLIC applies). */
  onDone: (result: FastBookAgentDone) => void;
}) {
  const [name, setName] = useState(initialName.trim());
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [market, setMarket] = useState<AgentMarket>("bhutan");
  const [licenseNo, setLicenseNo] = useState("");
  const [state, setState] = useState<Step>({ step: "form" });
  const [pending, start] = useTransition();
  const keyRef = useRef(newIdempotencyKey());
  const nameRef = useRef<HTMLInputElement>(null);

  const [libRows, setLibRows] = useState<HotelRegistryProfile[]>([]);
  const [libError, setLibError] = useState<string | null>(null);

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) nameRef.current?.focus();
  }, []);

  /* Editing the agency after a duplicate check is a new submission. */
  useEffect(() => {
    keyRef.current = newIdempotencyKey();
  }, [name, phone, email, licenseNo, market, contactPerson]);

  useEffect(() => {
    if (state.step !== "form") return;
    const q = name.trim();
    if (q.length < 2) {
      setLibRows([]);
      setLibError(null);
      return;
    }
    const ac = new AbortController();
    const t = window.setTimeout(() => {
      void searchRegistry({ kind: "agent", q, limit: 5 }, ac.signal).then((res) => {
        if (ac.signal.aborted) return;
        if (res.ok) {
          setLibRows(res.data.profiles);
          setLibError(null);
        } else if (res.error !== "ABORTED") {
          setLibRows([]);
          setLibError(res.error);
        }
      });
    }, 220);
    return () => {
      window.clearTimeout(t);
      ac.abort();
    };
  }, [name, state.step]);

  const goRate = async (agentId: string, agentName: string) => {
    const [partners, cards] = await Promise.all([
      hydratePartnersRemote(),
      useCommercialStore.getState().hydrateRateCards(),
    ]);
    if (!partners.ok) console.error("[fastbook-agent] partners refresh failed", partners.error);
    if (!cards.ok) console.error("[fastbook-agent] rate cards refresh failed", cards.error);
    setState({ step: "rate", agentId, agentName });
  };

  const pickLibrary = (p: HotelRegistryProfile) => {
    start(async () => {
      if (p.hotelRowId) {
        await goRate(p.hotelRowId, p.displayName);
        return;
      }
      const res = await adoptRegistry(p.id);
      if (!res.ok) {
        toast.error("Could not add agent", { description: res.error });
        return;
      }
      if (!res.data.hotelRowId) {
        toast.error(`${p.displayName} cannot be booked yet`, { description: "Registry status blocks bookings" });
        return;
      }
      toast.success(`${p.displayName} added to this hotel`);
      await goRate(res.data.hotelRowId, p.displayName);
    });
  };

  const submit = (force: boolean) => {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      toast.error("Agency name is required");
      nameRef.current?.focus();
      return;
    }
    if (email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      toast.error("Email looks invalid");
      return;
    }
    start(async () => {
      const res = await submitRegistry(
        {
          kind: "agent",
          displayName: trimmed,
          contactPerson: contactPerson.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          market,
          licenseNo: licenseNo.trim() || null,
        },
        { force, idempotencyKey: keyRef.current },
      );
      if (!res.ok) {
        toast.error("Agent not saved", { description: res.error });
        return;
      }
      if (res.data.outcome === "needs_confirmation") {
        setState({ step: "confirm", matches: res.data.matches });
        return;
      }
      if (!res.data.hotelRowId) {
        toast.error(`${res.data.profile.displayName} cannot be booked yet`, {
          description: "Registry status blocks bookings",
        });
        return;
      }
      toast.success(
        res.data.outcome === "created"
          ? `${res.data.profile.displayName} added · sent to Innora for verification`
          : `${res.data.profile.displayName} already in the library — added to this hotel`,
      );
      await goRate(res.data.hotelRowId, res.data.profile.displayName);
    });
  };

  const adoptMatch = (id: string, displayName: string) => {
    start(async () => {
      const res = await adoptRegistry(id);
      if (!res.ok) {
        toast.error("Could not add agent", { description: res.error });
        return;
      }
      if (!res.data.hotelRowId) {
        toast.error(`${displayName} cannot be booked yet`);
        return;
      }
      toast.success(`${displayName} added to this hotel`);
      await goRate(res.data.hotelRowId, displayName);
    });
  };

  return (
    <div
      className="absolute inset-0 z-40 flex flex-col overflow-hidden bg-[var(--hos-solid,var(--hos-canvas))]"
      data-testid="fast-book-agent-panel"
      data-vaul-no-drag
      role="region"
      aria-label="Add tour operator"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--hos-line)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onClose} aria-label="Back to booking">
            <ArrowLeft className="size-4" />
          </Button>
          <strong className="truncate text-sm text-[var(--hos-ink)]">
            {state.step === "rate" ? `Rate card · ${state.agentName}` : "New tour operator"}
          </strong>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close add agent">
          <X className="size-4" />
        </Button>
      </div>

      <div className="hos-scrollbar-slim min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 text-xs">
        {state.step === "form" ? (
          <div className="mx-auto grid max-w-xl gap-3">
            <label className="grid gap-1">
              <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                Agency name <span className="text-[var(--hos-ruby)]">*</span>
              </span>
              <input
                ref={nameRef}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputCls}
                autoComplete="off"
                data-testid="fast-book-agent-name"
              />
            </label>

            {libError ? (
              <p className="m-0 text-[11px] text-[var(--hos-ruby)]">Library search failed: {libError}</p>
            ) : libRows.length > 0 ? (
              <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                <p className="m-0 border-b border-[var(--hos-line)] px-3 py-2 text-[11px] font-semibold text-[var(--hos-ink-2)]">
                  Already in the Innora library — use one instead of adding a duplicate
                </p>
                <ul className="m-0 list-none p-0">
                  {libRows.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center gap-2 border-b border-[var(--hos-line)] px-3 py-2 last:border-b-0"
                      data-testid="fast-book-agent-lib-row"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-[var(--hos-ink)]">{p.displayName}</div>
                        <div className="truncate text-[11px] text-[var(--hos-ink-3)]">
                          {[p.badge.label, p.licenseNo, p.phone].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={pending || !p.bookable}
                        onClick={() => pickLibrary(p)}
                        data-testid="fast-book-agent-lib-use"
                      >
                        {p.hotelRowId ? (
                          <>
                            <Check className="size-3.5" aria-hidden /> Pick
                          </>
                        ) : p.bookable ? (
                          "Use"
                        ) : (
                          "Blocked"
                        )}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">Contact person</span>
                <input value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} className={inputCls} />
              </label>
              <label className="grid gap-1">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">Phone</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputCls}
                  inputMode="tel"
                  autoComplete="off"
                />
              </label>
              <label className="grid gap-1">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">Email</span>
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                  inputMode="email"
                  autoComplete="off"
                />
              </label>
              <label className="grid gap-1">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">Market</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label="Market">
                  {AGENT_MARKETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={market === m}
                      onClick={() => setMarket(m)}
                      className={`min-h-10 flex-1 rounded-xl border px-2 text-[12px] font-semibold ${
                        market === m
                          ? "border-[var(--hos-primary)] bg-[var(--hos-primary-container)] text-[var(--hos-primary-on-container)]"
                          : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
                      }`}
                    >
                      {MARKET_LABEL[m]}
                    </button>
                  ))}
                </div>
              </label>
              <label className="grid gap-1 sm:col-span-2">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">TCB licence (optional)</span>
                <input value={licenseNo} onChange={(e) => setLicenseNo(e.target.value)} className={inputCls} />
              </label>
            </div>
            <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
              Saved to this hotel now and sent to Innora for verification. You can book them straight away.
            </p>
          </div>
        ) : state.step === "confirm" ? (
          <div className="mx-auto grid max-w-xl gap-3" data-testid="fast-book-agent-confirm">
            <p className="m-0 text-[13px] text-[var(--hos-ink)]">
              Looks like this agency may already exist. Use the existing one, or create “{name.trim()}” anyway.
            </p>
            <ul className="m-0 grid list-none gap-2 p-0">
              {state.matches.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-[var(--hos-ink)]">{m.displayName}</div>
                    <div className="truncate text-[11px] text-[var(--hos-ink-3)]">Same {MATCH_REASON[m.reason]}</div>
                  </div>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => adoptMatch(m.id, m.displayName)}>
                    Use existing
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <RateStep
            agentId={state.agentId}
            agentName={state.agentName}
            onDone={onDone}
          />
        )}
      </div>

      {state.step === "form" || state.step === "confirm" ? (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3">
          {state.step === "confirm" ? (
            <>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setState({ step: "form" })}>
                Edit
              </Button>
              <Button size="sm" disabled={pending} onClick={() => submit(true)} data-testid="fast-book-agent-force">
                {pending ? "Saving…" : "Create anyway"}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" disabled={pending} onClick={onClose}>
                Cancel
              </Button>
              <Button size="sm" disabled={pending} onClick={() => submit(false)} data-testid="fast-book-agent-save">
                {pending ? "Saving…" : "Save agent → rate card"}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function RateStep({
  agentId,
  agentName,
  onDone,
}: {
  agentId: string;
  agentName: string;
  onDone: (result: FastBookAgentDone) => void;
}) {
  const rateCards = useCommercialStore((s) => s.rateCards);
  const agentLinks = useCommercialStore((s) => s.agentLinks);
  const activeCards = useMemo(() => rateCards.filter((c) => c.active), [rateCards]);
  const cloneSources = useMemo(() => rateCardCloneSources(rateCards), [rateCards]);
  const cloneOn = cloneSources.filter((c) => c.active);
  const cloneOff = cloneSources.filter((c) => !c.active);
  const publicId = activeCards.find((c) => c.kind === "public")?.id ?? activeCards[0]?.id ?? "";
  const linkedIds = agentLinks[agentId] ?? [];
  const linkedId = linkedIds[0] ?? null;
  const [choice, setChoice] = useState<string>(linkedId ?? publicId);
  const [cloneFrom, setCloneFrom] = useState<string>(linkedId ?? publicId);
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const apply = () => {
    start(async () => {
      const store = useCommercialStore.getState();
      if (choice === NEW_CARD) {
        const base = store.rateCards.find((c) => c.id === cloneFrom);
        const res = await store.createRateCard({
          code: agentCardCode(agentName, store.rateCards.map((c) => c.code)),
          name: `${agentName} rates`,
          kind: "agent",
          cloneFromId: base?.id,
          agentId,
        });
        if (!res.ok) {
          setFailed(res.error);
          toast.error("Agent added; rate card not linked", { description: res.error });
          return;
        }
        toast.success(`${agentName} · new card ${base ? `copied from ${base.code}` : "created"}`);
        onDone({ agentId, rateCardId: res.id });
        return;
      }
      if (linkedIds.includes(choice) || (linkedIds.length === 0 && choice === publicId)) {
        onDone({ agentId, rateCardId: linkedIds.includes(choice) ? choice : null });
        return;
      }
      const res = await store.assignAgentRateCard(agentId, choice);
      if (!res.ok) {
        setFailed(res.error);
        toast.error("Agent added; rate card not linked", { description: res.error });
        return;
      }
      const code = store.rateCards.find((c) => c.id === choice)?.code ?? "card";
      toast.success(`${agentName} linked to ${code}`);
      onDone({ agentId, rateCardId: choice });
    });
  };

  return (
    <div className="mx-auto grid max-w-xl gap-3" data-testid="fast-book-agent-rate">
      <p className="m-0 text-[12px] text-[var(--hos-ink-2)]">
        Which rate card does <strong>{agentName}</strong> book on? You can edit the card's prices later under Rates.
      </p>
      <div role="radiogroup" aria-label="Rate card" className="grid gap-1.5">
        {activeCards.map((c) => (
          <label
            key={c.id}
            className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 ${
              choice === c.id ? "border-[var(--hos-primary)] bg-[var(--hos-primary-container)]" : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
            }`}
          >
            <input
              type="radio"
              name="fb-agent-card"
              checked={choice === c.id}
              onChange={() => setChoice(c.id)}
              data-testid="fast-book-agent-card"
              value={c.code}
            />
            <span className="font-mono text-[11px] font-bold text-[var(--hos-ink)]">{c.code}</span>
            <span className="truncate text-[12px] text-[var(--hos-ink-2)]">{c.name}</span>
            {linkedIds.includes(c.id) ? (
              <span className="ml-auto text-[10px] font-semibold text-[var(--hos-ink-3)]">linked</span>
            ) : null}
          </label>
        ))}
        <label
          className={`flex cursor-pointer flex-wrap items-center gap-2.5 rounded-xl border px-3 py-2.5 ${
            choice === NEW_CARD ? "border-[var(--hos-primary)] bg-[var(--hos-primary-container)]" : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
          }`}
        >
          <input
            type="radio"
            name="fb-agent-card"
            checked={choice === NEW_CARD}
            onChange={() => setChoice(NEW_CARD)}
            data-testid="fast-book-agent-card-new"
          />
          <span className="text-[12px] font-semibold text-[var(--hos-ink)]">New card for this agent — copy of</span>
          <select
            value={cloneFrom}
            onChange={(e) => {
              setCloneFrom(e.target.value);
              setChoice(NEW_CARD);
            }}
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-[12px]"
            aria-label="Copy prices from"
          >
            <optgroup label="On">
              {cloneOn.map((c) => (
                <option key={c.id} value={c.id}>
                  {rateCardCloneLabel(c, { codeOnly: true })}
                </option>
              ))}
            </optgroup>
            {cloneOff.length > 0 ? (
              <optgroup label="Off">
                {cloneOff.map((c) => (
                  <option key={c.id} value={c.id}>
                    {rateCardCloneLabel(c, { codeOnly: true })}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
      </div>
      {failed ? (
        <p className="m-0 rounded-xl border border-[var(--hos-ruby)] px-3 py-2 text-[11px] text-[var(--hos-ruby)]" role="alert">
          Agent is saved, but the rate card was not linked: {failed}. Retry, or skip and book on PUBLIC.
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        {failed ? (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => onDone({ agentId, rateCardId: linkedId })}>
            Skip — use {linkedId ? "linked card" : "PUBLIC"}
          </Button>
        ) : null}
        <Button size="sm" disabled={pending || (!choice && activeCards.length > 0)} onClick={apply} data-testid="fast-book-agent-rate-apply">
          {pending ? "Linking…" : failed ? "Retry" : "Use this rate card"}
        </Button>
      </div>
    </div>
  );
}
