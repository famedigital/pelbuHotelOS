/** Dish modifier presets — exact port from C:\GitHub\POS\lib\hospitality\modifiers.ts */

export type ModifierChip = {
  id: string;
  label: string;
  /** Extra Nu added to base price (paid add-ons). */
  deltaNu?: number;
};

export type ModifierGroup = {
  id: string;
  label: string;
  multi?: boolean;
  chips: ModifierChip[];
};

/** Match dish name / category to preset groups. */
export function modifierGroupsForDish(input: {
  name: string;
  category?: string;
}): ModifierGroup[] {
  const name = input.name.toLowerCase();
  const cat = (input.category || "").toLowerCase();
  const groups: ModifierGroup[] = [];

  if (/\bmomo\b/.test(name) || cat.includes("momo")) {
    groups.push({
      id: "momo-prep",
      label: "Prep",
      chips: [
        { id: "steamed", label: "Steamed" },
        { id: "fried", label: "Fried" },
        { id: "kothey", label: "Kothey" },
        { id: "chilli-extra", label: "Chilli Extra", deltaNu: 20 },
      ],
    });
  }

  if (
    /tea|coffee|suja|lipton|coke|sprite|fanta|juice|ice |power/.test(name) ||
    cat.includes("hot drink") ||
    cat.includes("cold drink") ||
    cat.includes("cafe")
  ) {
    groups.push({
      id: "drink",
      label: "Drink",
      multi: true,
      chips: [
        { id: "suja", label: "Suja" },
        { id: "sweet-milk", label: "Sweet Milk" },
        { id: "black", label: "Black" },
        { id: "no-sugar", label: "No Sugar" },
        { id: "less-ice", label: "Less Ice" },
      ],
    });
  }

  if (
    cat === "bar" ||
    /\b(k5|highland|vodka|wine|soju|breezer|lager|druk|11000|whisky|rum|gin|beer)\b/.test(name)
  ) {
    groups.push({
      id: "bar-pour",
      label: "Pour",
      chips: [
        { id: "30ml", label: "30ml" },
        { id: "60ml", label: "60ml" },
        { id: "bottle", label: "Bottle" },
        { id: "water", label: "Water" },
        { id: "soda", label: "Soda" },
        { id: "neat", label: "Neat" },
      ],
    });
  }

  if (groups.length) {
    groups.push({
      id: "kitchen-note",
      label: "Note",
      multi: true,
      chips: [
        { id: "no-onion", label: "No Onion" },
        { id: "less-spicy", label: "Less Spicy" },
        { id: "pack-separate", label: "Pack Separate" },
      ],
    });
  }

  return groups;
}

export function noteFromChips(chips: ModifierChip[]) {
  return chips.map((c) => c.label).join(" · ");
}

export function priceWithChips(baseNu: number, chips: ModifierChip[]) {
  const extra = chips.reduce((sum, c) => sum + (Number(c.deltaNu) || 0), 0);
  return Math.round((baseNu + extra) * 100) / 100;
}
