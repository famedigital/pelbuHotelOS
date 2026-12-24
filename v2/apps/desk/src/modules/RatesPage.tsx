import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  GlassPanel,
  MorphTabs,
  SheetFrame,
  SheetGrid,
  SheetMoreMenu,
  SheetRibbon,
  useIsPhone,
} from "@hos-v2/ui";
import { Plus, SlidersHorizontal, Users } from "lucide-react";
import { RatesMobileView } from "./mobile/RatesMobileView";
import { apiGet, newIdempotencyKey, runCommand, sessionPropertyId } from "../lib/api";
import {
  formatNu,
  ymd,
  addDays,
} from "../lib/front-office-store";
import { StripGstPinPanel } from "./rates/StripGstPinPanel";
import {
  cellBandNet,
  cellsForCard,
  rateCardCloneLabel,
  agentsAssignedToCard,
  rateCardCloneSources,
  useCommercialStore,
  type MealPlan,
  type OccupancyBand,
  type RateCardKind,
  type RoomTypeCode,
} from "../lib/commercial-store";
import {
  composeRateSheetPack,
  listMouAcceptances,
  publicB2bCardIds,
  type RateShareAudience,
} from "../lib/rate-sheet-share";
import { useRoomPhotosForRates } from "../lib/room-photo-store";
import { useNavigate } from "react-router-dom";
import { RateSheetPrintOverlay } from "./RateSheetPrintOverlay";
import { RateSheetShareModal } from "./RateSheetShareModal";
import { RateCardMealCosts } from "./RateCardMealCosts";
import { RateCardAssignModal } from "./RateCardAssignModal";
import { AgentAddModal } from "./registry/AgentAddModal";
import { rateCardCodeFromName } from "@hos-v2/domain";

const KIND_EDGE: Record<RateCardKind, string> = {
  public: "var(--hos-primary)",
  personal: "var(--hos-brass, #F59E0B)",
  agent: "var(--hos-teal, #0d7377)",
  mou: "var(--hos-ruby, #EF4444)",
  custom: "#111",
};

const OCC_BANDS: { id: OccupancyBand; label: string; hint: string }[] = [
  { id: "double", label: "Double", hint: "2 adults" },
  { id: "single", label: "Single", hint: "1 adult" },
  { id: "extra", label: "Extra", hint: "Extra bed / night" },
  { id: "child", label: "Child", hint: "6–11 yrs · 0–5 free" },
];

function TaxToggle({
  label,
  on,
  onChange,
  hint,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={hint}
      onClick={() => onChange(!on)}
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition ${
        on
          ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
          : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
      }`}
    >
      <span
        className={`relative inline-flex h-4 w-7 shrink-0 rounded-full transition ${
          on ? "bg-white/30" : "bg-[var(--hos-line)]"
        }`}
      >
        <span
          className={`absolute top-0.5 size-3 rounded-full bg-white shadow transition ${
            on ? "left-3.5" : "left-0.5"
          }`}
        />
      </span>
      {label} · {on ? "ON" : "OFF"}
    </button>
  );
}

const KIND_OPTIONS: { id: RateCardKind; label: string }[] = [
  { id: "public", label: "Public" },
  { id: "personal", label: "Personal" },
  { id: "agent", label: "Agent common" },
  { id: "mou", label: "MoU / special" },
  { id: "custom", label: "Custom" },
];

export function RatesPage() {
  const isPhone = useIsPhone();
  const season = useCommercialStore((s) => s.season);
  const mealPlan = useCommercialStore((s) => s.mealPlan);
  const scOn = useCommercialStore((s) => s.scOn);
  const gstOn = useCommercialStore((s) => s.gstOn);
  const scInclusive = useCommercialStore((s) => s.scInclusive);
  const gstInclusive = useCommercialStore((s) => s.gstInclusive);
  const cells = useCommercialStore((s) => s.cells);
  const rateCards = useCommercialStore((s) => s.rateCards);
  const agents = useCommercialStore((s) => s.agents);
  const agentLinks = useCommercialStore((s) => s.agentLinks);
  const selectedRateCardId = useCommercialStore((s) => s.selectedRateCardId);
  const setSeason = useCommercialStore((s) => s.setSeason);
  const setMealPlan = useCommercialStore((s) => s.setMealPlan);
  const setScOn = useCommercialStore((s) => s.setScOn);
  const setGstOn = useCommercialStore((s) => s.setGstOn);
  const setScInclusive = useCommercialStore((s) => s.setScInclusive);
  const setGstInclusive = useCommercialStore((s) => s.setGstInclusive);
  const selectRateCard = useCommercialStore((s) => s.selectRateCard);
  const setOccupancyRate = useCommercialStore((s) => s.setOccupancyRate);
  const clearPlanRate = useCommercialStore((s) => s.clearPlanRate);
  const [resettingType, setResettingType] = useState<string | null>(null);
  const createRateCard = useCommercialStore((s) => s.createRateCard);
  const archiveRateCard = useCommercialStore((s) => s.archiveRateCard);
  const setMealCosts = useCommercialStore((s) => s.setMealCosts);
  const roomTypes = useCommercialStore((s) => s.roomTypes);
  const roomPhotoCount = useRoomPhotosForRates().length;
  const navigate = useNavigate();
  const cardsLoaded = useCommercialStore((s) => s.cardsLoaded);
  const cardsError = useCommercialStore((s) => s.cardsError);
  const propertyMealRates = useCommercialStore((s) => s.propertyMealRates);
  const [savingCard, setSavingCard] = useState(false);
  const [newAgentId, setNewAgentId] = useState("");
  const quoteDisplay = useCommercialStore((s) => s.quoteDisplay);
  const shownFromNet = useCommercialStore((s) => s.shownFromNet);
  const netFromShown = useCommercialStore((s) => s.netFromShown);
  const [stripGstAsk, setStripGstAsk] = useState(false);
  const runStripGstBills = () => {
    setTaxOpen(true);
    setStripGstAsk(true);
  };

  const [showNew, setShowNew] = useState(false);
  const [newCodeTyped, setNewCodeTyped] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const autoCode = useMemo(
    () => (newName.trim() ? rateCardCodeFromName(newName, rateCards.map((c) => c.code)) : ""),
    [newName, rateCards],
  );
  const newCode = newCodeTyped ?? autoCode;
  const setNewCode = (v: string) => setNewCodeTyped(v);
  const [newKind, setNewKind] = useState<RateCardKind>("custom");
  const [cloneFrom, setCloneFrom] = useState(selectedRateCardId);
  const [ariStatus, setAriStatus] = useState<"idle" | "publishing" | "queued" | "failed">(
    "idle",
  );
  const [snapPlans, setSnapPlans] = useState(0);
  /** Draft strings so typing "5" is not converted mid-keystroke to "4" */
  const [editDrafts, setEditDrafts] = useState<Partial<Record<string, string>>>({});
  const [shareOpen, setShareOpen] = useState(false);
  const [shareAudience, setShareAudience] =
    useState<RateShareAudience>("public_b2b");
  const [shareAgentId, setShareAgentId] = useState<string | undefined>();
  const [printOpen, setPrintOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [addAgentOpen, setAddAgentOpen] = useState(false);
  const [acceptTick, setAcceptTick] = useState(0);
  const [taxOpen, setTaxOpen] = useState(false);
  const [cardQuery, setCardQuery] = useState("");

  useEffect(() => {
    setEditDrafts({});
  }, [selectedRateCardId, season, mealPlan, scOn, gstOn, scInclusive, gstInclusive]);

  const draftKey = (type: RoomTypeCode, band: OccupancyBand) => `${type}:${band}`;

  useEffect(() => {
    let cancelled = false;
    void apiGet<{ ok: boolean; ratePlans: unknown[] }>(
      `/v1/rates/snapshot?propertyId=${sessionPropertyId()}`,
    )
      .then((snap) => {
        if (!cancelled) setSnapPlans(snap.ratePlans?.length ?? 0);
      })
      .catch((err) => {
        console.warn("[rates] snapshot hydrate failed", err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const publishAri = async () => {
    if (!selected) {
      toast.error("Select a rate card");
      return;
    }
    setAriStatus("publishing");
    const plan = await runCommand<{ id: string }>("rates.createPlan", {
      code: selected.code,
      name: selected.name,
      mealPlan,
      idempotencyKey: newIdempotencyKey(),
    });
    let ratePlanId: string | null = null;
    if (plan.ok) {
      ratePlanId = plan.data.id;
    } else {
      const snap = await apiGet<{
        ok: boolean;
        ratePlans: { id: string; code: string }[];
      }>(`/v1/rates/snapshot?propertyId=${sessionPropertyId()}`);
      ratePlanId = snap.ratePlans.find((p) => p.code === selected.code)?.id ?? null;
      if (!ratePlanId) {
        setAriStatus("failed");
        toast.error(plan.error, { description: "Could not create or find rate plan" });
        return;
      }
    }
    const fromDate = ymd(new Date());
    const toDate = addDays(fromDate, 14);
    let failed = 0;
    for (const cell of visible) {
      const roomTypeId = cell.roomTypeId;
      const pub = await runCommand("rates.publishRange", {
        ratePlanId,
        roomTypeId,
        fromDate,
        toDate,
        typedAmountBtn: cell.netAmount,
        mode:
          scOn && scInclusive && gstOn && gstInclusive
            ? "all_in"
            : scOn && scInclusive
              ? "incl_sc"
              : "net",
        idempotencyKey: newIdempotencyKey(),
      });
      if (!pub.ok) failed += 1;
    }
    if (failed > 0) {
      setAriStatus("failed");
      toast.error(`ARI publish partial fail · ${failed} type(s)`, {
        description: "Queued cells that succeeded; check API logs",
      });
      return;
    }
    setAriStatus("queued");
    toast.success("ARI range queued", {
      description: `${selected.code} · ${fromDate}→${toDate} · status=queued (not live Channex)`,
    });
  };

  const activeCards = useMemo(
    () => rateCards.filter((c) => c.active),
    [rateCards],
  );
  const cloneSources = useMemo(() => rateCardCloneSources(rateCards), [rateCards]);
  const cloneOn = cloneSources.filter((c) => c.active);
  const cloneOff = cloneSources.filter((c) => !c.active);
  const filteredCards = useMemo(() => {
    const q = cardQuery.trim().toLowerCase();
    if (!q) return activeCards;
    return activeCards.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.kind.toLowerCase().includes(q),
    );
  }, [activeCards, cardQuery]);
  const selected =
    activeCards.find((c) => c.id === selectedRateCardId) ?? activeCards[0];
  const visible = selected
    ? cellsForCard(cells, selected.id, season, mealPlan)
    : [];

  const avgNet =
    visible.reduce((s, c) => s + cellBandNet(c, "double"), 0) /
    Math.max(1, roomTypes.length);
  const sample = quoteDisplay(Math.round(avgNet || 0));

  const assignedAgents = agentsAssignedToCard(agents, selected?.id);

  const printPack = composeRateSheetPack({
    cards: activeCards,
    cells,
    cardIds: selected
      ? [selected.id]
      : publicB2bCardIds(activeCards),
    season,
    mealPlan,
    confidential: selected?.kind === "mou",
  });

  const agentKind = newKind === "agent" || newKind === "mou";
  const submitNew = async () => {
    if (savingCard) return;
    setSavingCard(true);
    const res = await createRateCard({
      code: newCode,
      name: newName,
      kind: newKind,
      cloneFromId: cloneFrom || selected?.id || undefined,
      agentId: agentKind && newAgentId ? newAgentId : null,
    });
    setSavingCard(false);
    if (!res.ok) {
      toast.error("Rate card not saved", { description: res.error });
      return;
    }
    const linked = agentKind ? agents.find((a) => a.id === newAgentId) : undefined;
    toast.success("Rate card saved", {
      description: linked
        ? `${newName || newCode} · linked to ${linked.name}`
        : agentKind
          ? `${newName || newCode} · use Assign to link agents`
          : newName || newCode,
    });
    setShowNew(false);
    setNewCodeTyped(null);
    setNewName("");
    setNewAgentId("");
  };

  const saveRate = async (cardId: string, typeCode: RoomTypeCode, band: OccupancyBand, net: number) => {
    const res = await setOccupancyRate(cardId, typeCode, band, net);
    if (!res.ok) toast.error("Rate not saved", { description: res.error });
  };

  const resetPlanRow = async (cardId: string, typeCode: RoomTypeCode) => {
    if (resettingType) return;
    setResettingType(typeCode);
    const res = await clearPlanRate(cardId, typeCode);
    setResettingType(null);
    if (!res.ok) toast.error("Reset failed", { description: res.error });
    else toast.success(`${typeCode} ${mealPlan} back to EP + meal costs`);
  };

  if (isPhone) return <RatesMobileView />;

  const fieldModeLabel =
    !scInclusive && !gstInclusive
      ? "Base net"
      : [scInclusive ? "Incl SC" : null, gstInclusive ? "Incl GST" : null]
          .filter(Boolean)
          .join(" · ");

  return (
    <SheetFrame>
      <SheetRibbon
        title="Rates"
        tabs={[
          { id: "peak", label: "Peak" },
          { id: "lean", label: "Lean" },
        ]}
        tab={season}
        onTab={(id) => setSeason(id as typeof season)}
        find={
          <input
            type="search"
            value={cardQuery}
            onChange={(e) => setCardQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setCardQuery("");
                e.currentTarget.blur();
              }
            }}
            placeholder="Filter cards"
            aria-label="Filter rate cards"
            className="min-w-[160px] flex-1"
          />
        }
        chips={
          <>
            <span className="hos-sheet-chip">Meal {mealPlan}</span>
            <span className="hos-sheet-chip">GST {gstOn ? "ON" : "OFF"}</span>
            <span className="hos-sheet-chip">Avg {formatNu(Math.round(avgNet))}</span>
            <span className="hos-sheet-chip">Sample {formatNu(sample.total)}</span>
            <span className="hos-sheet-chip">API {snapPlans}</span>
          </>
        }
        more={
          <SheetMoreMenu
            items={[
              { id: "print", label: "Print", onSelect: () => setPrintOpen(true) },
              {
                id: "photos",
                label: roomPhotoCount > 0 ? `Room photos · ${roomPhotoCount}` : "Add room photos",
                onSelect: () => navigate("/settings?tab=rooms"),
              },
              {
                id: "share",
                label: "Share",
                onSelect: () => {
                  setShareAudience("public_b2b");
                  setShareAgentId(undefined);
                  setShareOpen(true);
                },
              },
              ...(selected?.kind === "mou" || assignedAgents[0]
                ? [
                    {
                      id: "mou",
                      label: "MoU share",
                      onSelect: () => {
                        setShareAudience("mou");
                        setShareAgentId(assignedAgents[0]?.id);
                        setShareOpen(true);
                      },
                    },
                  ]
                : []),
              {
                id: "ari",
                label: ariStatus === "publishing" ? "Publishing ARI…" : "Publish ARI",
                onSelect: () => {
                  void publishAri();
                },
                disabled: ariStatus === "publishing",
              },
            ]}
          />
        }
        primary={
          <Button
            size="sm"
            className="hos-btn-ink !rounded-xl"
            onClick={() => setShowNew((v) => !v)}
          >
            <Plus className="size-3.5" strokeWidth={2.25} />
            {showNew ? "Cancel" : "New card"}
          </Button>
        }
      />
      <SheetGrid>
      <div className="hos-sheet-scroll hos-scrollbar-slim flex min-h-0 flex-1 flex-col gap-2 p-2">
      {cardsError ? (
        <GlassPanel className="p-3 text-[12px] text-[var(--hos-ruby,#EF4444)]">
          Rate cards could not load: {cardsError}
        </GlassPanel>
      ) : !cardsLoaded ? (
        <GlassPanel className="p-3 text-[12px] text-[var(--hos-ink-3)]">Loading rate cards…</GlassPanel>
      ) : rateCards.length === 0 || roomTypes.length === 0 ? (
        <GlassPanel className="flex flex-wrap items-center justify-between gap-2 p-3 text-[12px] text-[var(--hos-ink-2)]">
          <span>
            {roomTypes.length === 0
              ? "No room types yet — run the hotel setup wizard to create rooms and the PUBLIC card."
              : "No rate cards yet — create the PUBLIC card with New card."}
          </span>
          {propertyMealRates.map > 0 ? (
            <span className="text-[11px] text-[var(--hos-ink-3)]">
              Hotel MAP per guest {formatNu(propertyMealRates.map)}
            </span>
          ) : null}
        </GlassPanel>
      ) : null}
      {showNew ? (
        <GlassPanel className="grid gap-3 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-[11px]">
            <span className="uppercase text-[var(--hos-ink-3)]">Name</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Silverpine International"
              className="hos-input rounded-xl px-3 py-2 text-xs"
              autoFocus
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px]">
            <span className="flex items-center justify-between uppercase text-[var(--hos-ink-3)]">
              Code
              {newCodeTyped !== null ? (
                <button
                  type="button"
                  className="cursor-pointer text-[10px] font-semibold normal-case text-[var(--hos-primary)]"
                  onClick={() => setNewCodeTyped(null)}
                >
                  Auto
                </button>
              ) : (
                <span className="text-[10px] normal-case">auto from name</span>
              )}
            </span>
            <input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder="SILVER-INTL"
              className="hos-input rounded-xl px-3 py-2 font-mono text-xs"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px]">
            <span className="uppercase text-[var(--hos-ink-3)]">Kind</span>
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as RateCardKind)}
              className="hos-input rounded-xl px-3 py-2 text-xs"
            >
              {KIND_OPTIONS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px]">
            <span className="uppercase text-[var(--hos-ink-3)]">Clone from</span>
            <select
              value={cloneFrom}
              onChange={(e) => setCloneFrom(e.target.value)}
              className="hos-input rounded-xl px-3 py-2 text-xs"
            >
              <optgroup label="On">
                {cloneOn.map((c) => (
                  <option key={c.id} value={c.id}>
                    {rateCardCloneLabel(c)}
                  </option>
                ))}
              </optgroup>
              {cloneOff.length > 0 ? (
                <optgroup label="Off">
                  {cloneOff.map((c) => (
                    <option key={c.id} value={c.id}>
                      {rateCardCloneLabel(c)}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </label>
          {agentKind ? (
            <label className="flex flex-col gap-1 text-[11px] sm:col-span-2">
              <span className="uppercase text-[var(--hos-ink-3)]">Link to agent</span>
              <select
                value={newAgentId}
                onChange={(e) => setNewAgentId(e.target.value)}
                className="hos-input rounded-xl px-3 py-2 text-xs"
              >
                <option value="">Link later (Assign)</option>
                {agents
                  .filter((a) => a.active)
                  .map((a) => {
                    const linkedIds = agentLinks[a.id] ?? [];
                    const linkedCodes = linkedIds
                      .map((id) => rateCards.find((c) => c.id === id)?.code)
                      .filter((code): code is string => Boolean(code));
                    return (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                        {linkedCodes.length ? ` · on ${linkedCodes.join(", ")}` : ""}
                      </option>
                    );
                  })}
              </select>
              {agents.length === 0 ? (
                <span className="text-[10px] text-[var(--hos-ink-3)]">
                  No agents at this hotel yet —{" "}
                  <button
                    type="button"
                    className="cursor-pointer font-semibold text-[var(--hos-primary)]"
                    onClick={() => setAddAgentOpen(true)}
                  >
                    add one
                  </button>
                </span>
              ) : null}
            </label>
          ) : null}
          <div className="sm:col-span-2 lg:col-span-4">
            <Button
              size="sm"
              className="hos-btn-ink !rounded-xl"
              disabled={savingCard}
              onClick={() => void submitNew()}
            >
              {savingCard ? "Saving…" : "Create card"}
            </Button>
          </div>
        </GlassPanel>
      ) : null}

      <div className="flex min-w-0 flex-col gap-2 lg:flex-row">
        <GlassPanel className="flex w-full shrink-0 flex-col gap-2 p-2 lg:sticky lg:top-0 lg:max-h-[min(100%,calc(100dvh-11rem))] lg:w-56">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-black uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
              Cards · {activeCards.length}
            </span>
          </div>
          <div className="hos-scrollbar-slim flex min-h-0 gap-1.5 overflow-x-auto pb-1 lg:max-h-[min(28rem,calc(100dvh-14rem))] lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0">
          {filteredCards.length === 0 ? (
            <p className="m-0 px-2 py-3 text-[11px] text-[var(--hos-ink-3)]">No cards match</p>
          ) : null}
          {filteredCards.map((c) => {
            const n = agentsAssignedToCard(agents, c.id).length;
            const active = selected?.id === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => selectRateCard(c.id)}
                className={`min-w-[8rem] shrink-0 rounded-xl border px-3 py-2.5 text-left text-xs transition lg:min-w-0 ${
                  active
                    ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_12%,var(--hos-cell))] shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]"
                    : "border-transparent bg-transparent hover:bg-[color-mix(in_srgb,var(--hos-ink)_4%,transparent)]"
                }`}
                style={{ borderLeftWidth: 3, borderLeftColor: KIND_EDGE[c.kind] }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-bold ${active ? "text-[var(--hos-primary)]" : "text-[var(--hos-ink)]"}`}>
                    {c.code}
                  </span>
                  {n > 0 ? (
                    <span className="rounded-full bg-[color-mix(in_srgb,var(--hos-ink)_8%,transparent)] px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-[var(--hos-ink-3)]">
                      {n}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 truncate text-[10px] text-[var(--hos-ink-3)]">{c.name}</div>
                <div className="mt-1 text-[9px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
                  {c.kind}
                </div>
              </button>
            );
          })}
          </div>
        </GlassPanel>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <MorphTabs
              glowId="ratesMealGlow"
              value={mealPlan}
              onChange={setMealPlan}
              items={(["EP", "CP", "MAP", "AP"] as MealPlan[]).map((m) => ({
                id: m,
                label: m,
              }))}
            />
            <button
              type="button"
              onClick={() => setTaxOpen((v) => !v)}
              className="hos-btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 text-[11px] font-semibold text-[var(--hos-ink-2)]"
            >
              <SlidersHorizontal className="size-3.5" strokeWidth={2} />
              {fieldModeLabel}
              {gstOn ? " · GST on" : " · GST off"}
            </button>
          </div>

          {taxOpen ? (
            <GlassPanel className="flex flex-col gap-2 p-3">
              {!gstOn ? (
                <div className="flex flex-col gap-2 rounded-xl border border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-brass)_10%,var(--hos-cell))] px-2.5 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="m-0 text-[11px] text-[var(--hos-brass-ink)]">
                    GST OFF — new license. Strip old GST lines from open bills if needed.
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="!h-8 shrink-0 !rounded-full text-[11px]"
                    onClick={runStripGstBills}
                  >
                    Strip GST from bills
                  </Button>
                </div>
              ) : null}
              {stripGstAsk ? <StripGstPinPanel onClose={() => setStripGstAsk(false)} /> : null}
              <div className="flex flex-wrap gap-2">
                <TaxToggle
                  label="Service charge"
                  on={scOn}
                  onChange={(v) => {
                    void setScOn(v).then((res) => {
                      if (!res.ok) toast.error("Service charge not saved", { description: res.error });
                    });
                  }}
                  hint="10% SC on base"
                />
                <TaxToggle
                  label="GST"
                  on={gstOn}
                  onChange={(v) => {
                    void setGstOn(v).then((res) => {
                      if (!res.ok) {
                        toast.error("GST not saved", { description: res.error });
                        return;
                      }
                      toast.success(v ? "GST on · saved" : "GST off · saved");
                      if (!v) {
                        toast.message("GST off", {
                          action: { label: "Strip bills", onClick: runStripGstBills },
                        });
                      }
                    });
                  }}
                  hint="Keep OFF until GST-eligible"
                />
                <TaxToggle
                  label="Incl. SC in field"
                  on={scInclusive}
                  onChange={setScInclusive}
                  hint={scOn ? "Type / see with SC" : "Turn SC on first"}
                />
                <TaxToggle
                  label="Incl. GST in field"
                  on={gstInclusive}
                  onChange={setGstInclusive}
                  hint={gstOn ? "Type / see with GST" : "Turn GST on first"}
                />
              </div>
            </GlassPanel>
          ) : null}

          {selected ? (
            <div
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5"
              style={{ borderLeftWidth: 3, borderLeftColor: KIND_EDGE[selected.kind] }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-[14px] text-[var(--hos-ink)]">{selected.name}</strong>
                  <Badge tone="teal">{selected.kind}</Badge>
                  <Badge tone={gstOn ? "success" : "danger"}>{gstOn ? "GST ON" : "GST OFF"}</Badge>
                  <span className="font-mono text-[11px] text-[var(--hos-ink-3)]">
                    {selected.code}
                  </span>
                </div>
                <p className="m-0 mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
                  {assignedAgents.length
                    ? `Assigned ${assignedAgents.map((a) => a.code).join(" · ")}`
                    : selected.kind === "personal" || selected.code.toUpperCase() === "WALKIN"
                      ? "Walk-in book · FastBook uses this card unless staff pick another. Agents are assigned separately."
                      : "No agents on this card"}
                  {" · "}
                  GST {gstOn ? "on" : "off"}
                  {" · "}
                  Fields = {fieldModeLabel} · save on blur
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="!rounded-xl"
                onClick={() => setAssignOpen(true)}
                data-testid="ratecard-assign-open"
              >
                <Users className="size-3.5" strokeWidth={2} />
                Assign
              </Button>
              {selected.kind !== "public" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void archiveRateCard(selected.id).then((res) => {
                      if (!res.ok) toast.error("Archive failed", { description: res.error });
                      else toast.success("Rate card archived — linked agents moved to PUBLIC");
                    });
                  }}
                >
                  Archive
                </Button>
              ) : null}
            </div>
          ) : null}

          {selected ? <RateCardMealCosts card={selected} /> : null}

          {assignOpen && selected ? (
            <RateCardAssignModal
              card={{ id: selected.id, code: selected.code, name: selected.name, kind: selected.kind }}
              onClose={() => setAssignOpen(false)}
              onAddAgent={() => {
                setAssignOpen(false);
                setAddAgentOpen(true);
              }}
            />
          ) : null}
          {addAgentOpen ? (
            <AgentAddModal
              assignCardId={selected?.id ?? null}
              onClose={() => {
                setAddAgentOpen(false);
                if (selected) setAssignOpen(true);
              }}
            />
          ) : null}

          {listMouAcceptances().length > 0 ? (
            <GlassPanel className="p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <strong className="text-[11px] uppercase tracking-wide text-[var(--hos-ink-3)]">
                  MoU acceptances
                </strong>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setAcceptTick((n) => n + 1)}
                >
                  Refresh
                </Button>
              </div>
              <ul className="m-0 max-h-28 list-none space-y-1 overflow-y-auto p-0 text-[11px]">
                {listMouAcceptances()
                  .slice(0, 8)
                  .map((a) => (
                    <li
                      key={`${a.id}-${acceptTick}`}
                      className="flex flex-wrap justify-between gap-2 border-b border-[var(--hos-line)] py-1"
                    >
                      <span>
                        {a.agentName} · {a.signerName}
                      </span>
                      <span className="font-mono text-[var(--hos-ink-3)]">
                        {new Date(a.acceptedAt).toLocaleString("en-GB")}
                      </span>
                    </li>
                  ))}
              </ul>
            </GlassPanel>
          ) : null}

          <GlassPanel className="overflow-hidden p-0">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-surface)_90%,transparent)] px-3.5 py-2">
              <p className="m-0 text-[11px] font-medium text-[var(--hos-ink-3)]">
                Matrix · {season} · {mealPlan} · {fieldModeLabel} · GST {gstOn ? "on" : "off"}
              </p>
              <span className="text-[10px] text-[var(--hos-ink-3)]">
                {mealPlan === "EP"
                  ? "Enter / blur saves"
                  : `Blank rows = EP + meal costs · type a ${mealPlan} rate to override`}
              </span>
            </div>
            <div className="hos-scrollbar-slim overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hos-line)] bg-[var(--hos-cell)] text-[10px] uppercase tracking-wide text-[var(--hos-ink-3)]">
                  <th className="sticky left-0 z-[1] bg-[var(--hos-cell)] px-3 py-2.5">
                    Room
                  </th>
                  {OCC_BANDS.map((b) => (
                    <th key={b.id} className="px-2 py-2.5" title={b.hint}>
                      {b.label}
                      <div className="font-normal normal-case tracking-normal text-[9px] opacity-70">
                        {b.hint}
                      </div>
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-right">Dbl sell</th>
                </tr>
              </thead>
              <tbody>
                {roomTypes.map((t, rowIdx) => {
                  const cell = visible.find((c) => c.typeCode === t.code);
                  const doubleSell = quoteDisplay(
                    cell ? cellBandNet(cell, "double") : 0,
                  );
                  const zebra =
                    rowIdx % 2 === 0
                      ? "bg-[var(--hos-cell)]"
                      : "bg-[color-mix(in_srgb,var(--hos-ink)_2.5%,var(--hos-cell))]";
                  return (
                    <tr
                      key={t.code}
                      className={`border-b border-[var(--hos-line)] ${zebra} hover:bg-[color-mix(in_srgb,var(--hos-primary)_6%,var(--hos-cell))]`}
                    >
                      <td className={`sticky left-0 z-[1] px-3 py-2.5 align-middle ${zebra}`}>
                        <strong className="block text-[12px] text-[var(--hos-ink)]">
                          {t.code}
                        </strong>
                        <div className="text-[10px] text-[var(--hos-ink-3)]">{t.name}</div>
                        {mealPlan !== "EP" && cell ? (
                          cell.custom ? (
                            <div className="mt-1 flex items-center gap-1.5">
                              <span className="rounded-full bg-[color-mix(in_srgb,var(--hos-primary)_14%,transparent)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--hos-primary)]">
                                Custom {mealPlan}
                              </span>
                              <button
                                type="button"
                                disabled={!selected || resettingType !== null}
                                onClick={() => selected && void resetPlanRow(selected.id, t.code)}
                                className="text-[9px] font-medium text-[var(--hos-ink-3)] underline underline-offset-2 hover:text-[var(--hos-ink)] disabled:opacity-50"
                              >
                                {resettingType === t.code ? "Resetting…" : "Reset"}
                              </button>
                            </div>
                          ) : (
                            <div className="mt-1 text-[9px] text-[var(--hos-ink-3)]">EP + meals</div>
                          )
                        ) : null}
                      </td>
                      {OCC_BANDS.map((b) => {
                        const key = draftKey(t.code, b.id);
                        const storedNet = cell ? cellBandNet(cell, b.id) : 0;
                        const draft = editDrafts[key];
                        const editing = draft !== undefined;
                        const liveNet =
                          editing && draft !== ""
                            ? netFromShown(Number(draft) || 0)
                            : storedNet;
                        const q = quoteDisplay(liveNet);
                        const display = shownFromNet(storedNet);
                        return (
                          <td key={b.id} className="px-2 py-2 align-middle">
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label={`${t.code} ${b.label}`}
                              value={editing ? draft : String(display)}
                              disabled={!selected || (mealPlan !== "EP" && !cell)}
                              title={
                                mealPlan !== "EP" && !cell
                                  ? "Set the EP room rate first"
                                  : mealPlan !== "EP" && !cell?.custom
                                    ? `EP + meal costs — type to set a custom ${mealPlan} rate`
                                    : undefined
                              }
                              onChange={(e) => {
                                const raw = e.target.value.replace(/[^\d.]/g, "");
                                setEditDrafts((d) => ({ ...d, [key]: raw }));
                              }}
                              onFocus={(e) => e.currentTarget.select()}
                              onBlur={() => {
                                if (!selected) return;
                                const raw = editDrafts[key];
                                if (raw === undefined || raw === "") {
                                  setEditDrafts((d) => {
                                    const next = { ...d };
                                    delete next[key];
                                    return next;
                                  });
                                  return;
                                }
                                void saveRate(
                                  selected.id,
                                  t.code,
                                  b.id,
                                  netFromShown(Number(raw) || 0),
                                );
                                setEditDrafts((d) => {
                                  const next = { ...d };
                                  delete next[key];
                                  return next;
                                });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              className={`w-[5.75rem] rounded-xl border px-2.5 py-2 font-mono text-xs font-semibold tabular-nums outline-none transition focus:border-[var(--hos-primary)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--hos-primary)_25%,transparent)] ${
                                editing
                                  ? "border-[var(--hos-primary)] bg-white text-[var(--hos-ink)]"
                                  : "border-[var(--hos-line)] bg-[var(--hos-surface)] text-[var(--hos-ink)]"
                              }`}
                            />
                            <div
                              className={`mt-1 font-mono text-[9px] tabular-nums ${
                                editing
                                  ? "text-[var(--hos-primary)]"
                                  : "text-[var(--hos-ink-3)]"
                              }`}
                            >
                              → {formatNu(q.total)}
                            </div>
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5 text-right align-middle font-mono text-[13px] font-black tabular-nums text-[var(--hos-ink)]">
                        {formatNu(doubleSell.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            <p className="m-0 border-t border-[var(--hos-line)] px-3.5 py-2 text-[10px] text-[var(--hos-ink-3)]">
              Child 0–5 free · 6–11 Child rate · 12+ adult · Extra = third person / mattress
            </p>
          </GlassPanel>
        </div>
      </div>
    </div>

      <RateSheetShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        season={season}
        mealPlan={mealPlan}
        initialAudience={shareAudience}
        initialAgentId={shareAgentId}
      />

      <RateSheetPrintOverlay
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        pack={printPack}
        title={`Print / Save PDF · ${selected?.code ?? "sheet"} · ${season} · ${mealPlan}`}
      />
      </SheetGrid>
    </SheetFrame>
  );
}
