import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, GlassPanel } from "@hos-v2/ui";
import { formatNu } from "../lib/front-office-store";
import { useCommercialStore, type MealCosts, type RateCard } from "../lib/commercial-store";

const MEALS = [
  { id: "breakfast", label: "Breakfast", plans: "CP · MAP · AP" },
  { id: "lunch", label: "Lunch", plans: "AP" },
  { id: "dinner", label: "Dinner", plans: "MAP · AP" },
] as const;

type Draft = Record<keyof MealCosts, string>;

function toDraft(c: MealCosts): Draft {
  const s = (v: number | null) => (v == null ? "" : String(v));
  return {
    breakfastAdult: s(c.breakfastAdult),
    breakfastChild: s(c.breakfastChild),
    lunchAdult: s(c.lunchAdult),
    lunchChild: s(c.lunchChild),
    dinnerAdult: s(c.dinnerAdult),
    dinnerChild: s(c.dinnerChild),
  };
}

function fromDraft(d: Draft): MealCosts {
  const n = (v: string) => (v.trim() === "" ? null : Math.max(0, Number(v) || 0));
  return {
    breakfastAdult: n(d.breakfastAdult),
    breakfastChild: n(d.breakfastChild),
    lunchAdult: n(d.lunchAdult),
    lunchChild: n(d.lunchChild),
    dinnerAdult: n(d.dinnerAdult),
    dinnerChild: n(d.dinnerChild),
  };
}

/** Per-card breakfast / lunch / dinner net per guest. MAP = breakfast + dinner. */
export function RateCardMealCosts({ card }: { card: RateCard }) {
  const setMealCosts = useCommercialStore((s) => s.setMealCosts);
  const fallback = useCommercialStore((s) => s.propertyMealRates);
  const [draft, setDraft] = useState<Draft>(() => toDraft(card.mealCosts));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(toDraft(card.mealCosts));
  }, [card.id, card.mealCosts]);

  const dirty = JSON.stringify(fromDraft(draft)) !== JSON.stringify(card.mealCosts);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const res = await setMealCosts(card.id, fromDraft(draft));
    setSaving(false);
    if (!res.ok) {
      toast.error("Meal costs not saved", { description: res.error });
      setDraft(toDraft(card.mealCosts));
      return;
    }
    toast.success(`Meal costs saved · ${card.code}`);
  };

  const input = (key: keyof MealCosts, label: string) => (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={draft[key]}
      placeholder={key.endsWith("Child") ? "= adult" : "—"}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d.]/g, "");
        setDraft((d) => ({ ...d, [key]: raw }));
      }}
      className="hos-input w-[5.5rem] !rounded-xl !px-2.5 !py-1.5 font-mono text-xs tabular-nums"
    />
  );

  return (
    <GlassPanel className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-[11px] uppercase tracking-wide text-[var(--hos-ink-3)]">
          Meal costs per guest · {card.code}
        </strong>
        <Button
          size="sm"
          className="hos-btn-ink !rounded-xl"
          disabled={!dirty || saving}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save meals"}
        </Button>
      </div>
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-[var(--hos-ink-3)]">
            <th className="py-1 pr-2">Meal</th>
            <th className="py-1 pr-2">Adult (Nu.)</th>
            <th className="py-1 pr-2">Child (Nu.)</th>
            <th className="py-1">Used in</th>
          </tr>
        </thead>
        <tbody>
          {MEALS.map((m) => (
            <tr key={m.id} className="border-t border-[var(--hos-line)]">
              <td className="py-1.5 pr-2 font-semibold text-[var(--hos-ink)]">{m.label}</td>
              <td className="py-1.5 pr-2">{input(`${m.id}Adult`, `${m.label} adult`)}</td>
              <td className="py-1.5 pr-2">{input(`${m.id}Child`, `${m.label} child`)}</td>
              <td className="py-1.5 text-[11px] text-[var(--hos-ink-3)]">{m.plans}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 text-[10px] text-[var(--hos-ink-3)]">
        CP = breakfast · MAP = breakfast + dinner · AP = all three. Blank child = adult price. If a
        plan&apos;s adult meal is blank, the hotel plan rate per guest applies (CP{" "}
        {formatNu(fallback.cp)} · MAP {formatNu(fallback.map)} · AP {formatNu(fallback.ap)}).
      </p>
    </GlassPanel>
  );
}
