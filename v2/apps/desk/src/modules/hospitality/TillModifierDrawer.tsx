/** Exact port of C:\GitHub\POS\components\hospitality\till-modifier-drawer.tsx */
import { useMemo, useState } from "react";
import {
  modifierGroupsForDish,
  noteFromChips,
  priceWithChips,
  type ModifierChip,
} from "../../lib/hospitality/modifiers";
import type { MenuRow } from "../../lib/hospitality/types";

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

export function TillModifierDrawer({
  dish,
  open,
  onClose,
  onConfirm,
}: {
  dish: MenuRow | null;
  open: boolean;
  onClose: () => void;
  onConfirm: (input: { note: string; priceNu: number; chips: ModifierChip[] }) => void;
}) {
  const groups = useMemo(
    () => (dish ? modifierGroupsForDish({ name: dish.name, category: dish.category }) : []),
    [dish],
  );
  const [picked, setPicked] = useState<ModifierChip[]>([]);

  const dishKey = dish?.id ?? "";
  const [lastKey, setLastKey] = useState(dishKey);
  if (dishKey !== lastKey) {
    setLastKey(dishKey);
    setPicked([]);
  }

  if (!open || !dish || !groups.length) return null;

  const price = priceWithChips(dish.priceNu, picked);

  function toggle(chip: ModifierChip, multi?: boolean) {
    setPicked((cur) => {
      const has = cur.some((c) => c.id === chip.id);
      if (has) return cur.filter((c) => c.id !== chip.id);
      if (multi) return [...cur, chip];
      const group = groups.find((g) => g.chips.some((c) => c.id === chip.id));
      const siblingIds = new Set((group?.chips ?? []).map((c) => c.id));
      return [...cur.filter((c) => !siblingIds.has(c.id)), chip];
    });
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center"
      data-testid="hosp-modifier-drawer"
      role="dialog"
      aria-label={`Modifiers for ${dish.name}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-[var(--line)] bg-[var(--paper)] p-4 text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-xs font-medium tracking-[0.14em] text-[var(--ink-mute)] uppercase">
          Customize
        </p>
        <h3 className="text-xl font-semibold text-[var(--pine)]">{dish.name}</h3>
        <p className="tabular-nums text-sm text-[var(--ink-mute)]">Nu {money(price)}</p>

        <div className="mt-3 grid gap-3">
          {groups.map((group) => (
            <div key={group.id}>
              <p className="mb-1 text-xs font-medium text-[var(--ink-mute)]">{group.label}</p>
              <div className="flex flex-wrap gap-1.5">
                {group.chips.map((chip) => {
                  const on = picked.some((c) => c.id === chip.id);
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      data-testid={`mod-${chip.id}`}
                      className={`h-10 cursor-pointer border px-3 text-sm ${
                        on
                          ? "border-[var(--pine)] bg-[var(--pine)] text-white"
                          : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)]"
                      }`}
                      onClick={() => toggle(chip, group.multi)}
                    >
                      {chip.label}
                      {chip.deltaNu ? ` +${chip.deltaNu}` : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex gap-2">
          <button type="button" className="hosp-btn hosp-btn-line h-12 flex-1" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="hosp-btn hosp-btn-saffron h-12 flex-1"
            data-testid="mod-confirm"
            onClick={() =>
              onConfirm({
                note: noteFromChips(picked),
                priceNu: price,
                chips: picked,
              })
            }
          >
            Add · Nu {money(price)}
          </button>
        </div>
      </div>
    </div>
  );
}
