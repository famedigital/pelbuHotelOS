/**
 * Premium category tints for hospitality menu chips + dish cards.
 * Food Planet canon names first, then fuzzy family match.
 */

export type MenuCategoryTheme = {
  key: string;
  wash: string;
  solid: string;
  accent: string;
  ink: string;
  label: string;
  /** Soft tint for price / chip idle */
  soft: string;
};

const FALLBACK: MenuCategoryTheme = {
  key: "menu",
  wash: "bg-[color:var(--glass-bg)] dark:bg-stone-900/60",
  solid: "bg-stone-800 text-white dark:bg-stone-100 dark:text-stone-900",
  accent: "bg-stone-500",
  ink: "text-stone-900 dark:text-stone-50",
  label: "Menu",
  soft: "bg-stone-200/80 text-stone-700 dark:bg-stone-800 dark:text-stone-200",
};

/** Exact Food Planet category names from `docs/foodplanet/MENU.md`. */
const FOOD_PLANET_EXACT: Record<string, Omit<MenuCategoryTheme, "key">> = {
  "main veg thali": {
    wash: "bg-emerald-100/90 dark:bg-emerald-950/45",
    solid: "bg-emerald-700 text-white",
    accent: "bg-emerald-500",
    ink: "text-emerald-950 dark:text-emerald-50",
    label: "Veg thali",
    soft: "bg-emerald-200/70 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100",
  },
  "main non-veg thali": {
    wash: "bg-rose-100/90 dark:bg-rose-950/45",
    solid: "bg-rose-700 text-white",
    accent: "bg-rose-500",
    ink: "text-rose-950 dark:text-rose-50",
    label: "Non-veg",
    soft: "bg-rose-200/70 text-rose-900 dark:bg-rose-900/50 dark:text-rose-100",
  },
  pizza: {
    wash: "bg-red-100/90 dark:bg-red-950/40",
    solid: "bg-red-700 text-white",
    accent: "bg-red-500",
    ink: "text-red-950 dark:text-red-50",
    label: "Pizza",
    soft: "bg-red-200/70 text-red-900 dark:bg-red-900/50 dark:text-red-100",
  },
  "hot drinks": {
    wash: "bg-amber-100/90 dark:bg-amber-950/40",
    solid: "bg-amber-700 text-white",
    accent: "bg-amber-500",
    ink: "text-amber-950 dark:text-amber-50",
    label: "Hot drinks",
    soft: "bg-amber-200/70 text-amber-950 dark:bg-amber-900/50 dark:text-amber-100",
  },
  "cold drinks": {
    wash: "bg-sky-100/90 dark:bg-sky-950/45",
    solid: "bg-sky-600 text-white",
    accent: "bg-sky-500",
    ink: "text-sky-950 dark:text-sky-50",
    label: "Cold drinks",
    soft: "bg-sky-200/70 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100",
  },
  noodles: {
    wash: "bg-orange-100/90 dark:bg-orange-950/40",
    solid: "bg-orange-600 text-white",
    accent: "bg-orange-500",
    ink: "text-orange-950 dark:text-orange-50",
    label: "Noodles",
    soft: "bg-orange-200/70 text-orange-900 dark:bg-orange-900/50 dark:text-orange-100",
  },
  "fast food": {
    wash: "bg-lime-100/90 dark:bg-lime-950/35",
    solid: "bg-lime-700 text-white",
    accent: "bg-lime-500",
    ink: "text-lime-950 dark:text-lime-50",
    label: "Fast food",
    soft: "bg-lime-200/70 text-lime-900 dark:bg-lime-900/50 dark:text-lime-100",
  },
  momo: {
    wash: "bg-yellow-100/90 dark:bg-yellow-950/35",
    solid: "bg-yellow-600 text-yellow-950",
    accent: "bg-yellow-400",
    ink: "text-yellow-950 dark:text-yellow-50",
    label: "Momo",
    soft: "bg-yellow-200/80 text-yellow-950 dark:bg-yellow-900/50 dark:text-yellow-100",
  },
  puri: {
    wash: "bg-teal-100/90 dark:bg-teal-950/40",
    solid: "bg-teal-700 text-white",
    accent: "bg-teal-500",
    ink: "text-teal-950 dark:text-teal-50",
    label: "Puri",
    soft: "bg-teal-200/70 text-teal-900 dark:bg-teal-900/50 dark:text-teal-100",
  },
  datshi: {
    wash: "bg-[#e8f5e9] dark:bg-emerald-950/40",
    solid: "bg-[#2e7d4f] text-white",
    accent: "bg-[#4caf70]",
    ink: "text-[#1b4332] dark:text-emerald-50",
    label: "Datshi",
    soft: "bg-[#c8e6c9] text-[#1b4332] dark:bg-emerald-900/50 dark:text-emerald-100",
  },
  "chilli & egg": {
    wash: "bg-[#fff3e0] dark:bg-orange-950/35",
    solid: "bg-[#e65100] text-white",
    accent: "bg-[#ff9100]",
    ink: "text-[#bf360c] dark:text-orange-50",
    label: "Chilli & egg",
    soft: "bg-[#ffe0b2] text-[#bf360c] dark:bg-orange-900/50 dark:text-orange-100",
  },
  bar: {
    wash: "bg-[#efe6dc] dark:bg-[#2a1f18]/55",
    solid: "bg-[#5c3a2e] text-[#f7f0e8]",
    accent: "bg-[#a66b4a]",
    ink: "text-[#3d261c] dark:text-[#f3ebe4]",
    label: "Bar",
    soft: "bg-[#e0d0c0] text-[#3d261c] dark:bg-[#3d261c]/60 dark:text-[#f3ebe4]",
  },
  roti: {
    wash: "bg-stone-100/90 dark:bg-stone-950/40",
    solid: "bg-stone-700 text-white",
    accent: "bg-stone-500",
    ink: "text-stone-950 dark:text-stone-50",
    label: "Roti",
    soft: "bg-stone-200/70 text-stone-900 dark:bg-stone-900/50 dark:text-stone-100",
  },
};

const FAMILY: Array<{ match: RegExp; theme: Omit<MenuCategoryTheme, "key"> }> = [
  { match: /momo/i, theme: FOOD_PLANET_EXACT.momo },
  { match: /main veg|veg thali/i, theme: FOOD_PLANET_EXACT["main veg thali"] },
  { match: /non-?veg|main non/i, theme: FOOD_PLANET_EXACT["main non-veg thali"] },
  { match: /pizza/i, theme: FOOD_PLANET_EXACT.pizza },
  { match: /hot drink/i, theme: FOOD_PLANET_EXACT["hot drinks"] },
  { match: /cold drink/i, theme: FOOD_PLANET_EXACT["cold drinks"] },
  { match: /noodle/i, theme: FOOD_PLANET_EXACT.noodles },
  { match: /fast food/i, theme: FOOD_PLANET_EXACT["fast food"] },
  { match: /puri/i, theme: FOOD_PLANET_EXACT.puri },
  { match: /datshi/i, theme: FOOD_PLANET_EXACT.datshi },
  { match: /chilli|egg/i, theme: FOOD_PLANET_EXACT["chilli & egg"] },
  { match: /roti/i, theme: FOOD_PLANET_EXACT.roti },
  { match: /bar/i, theme: FOOD_PLANET_EXACT.bar },
];

export function themeForCategory(category: string | null | undefined): MenuCategoryTheme {
  const raw = String(category || "Menu").trim() || "Menu";
  if (/^all$/i.test(raw)) {
    return {
      key: "all",
      wash: "bg-slate-100 dark:bg-slate-900/50",
      solid: "bg-slate-900 text-white dark:bg-white dark:text-slate-900",
      accent: "bg-[color:var(--jewel-pine)]",
      ink: "text-slate-900 dark:text-white",
      label: "All",
      soft: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
    };
  }
  const exact = FOOD_PLANET_EXACT[raw.toLowerCase()];
  if (exact) return { key: raw.toLowerCase(), ...exact };
  for (const row of FAMILY) {
    if (row.match.test(raw)) return { key: raw.toLowerCase(), ...row.theme };
  }
  return { ...FALLBACK, key: raw.toLowerCase(), label: raw };
}

/** Guest / till chip order — Thali families first, then Food Planet canon, then A–Z. */
const CATEGORY_RANK: Array<{ match: RegExp; rank: number }> = [
  // non-veg before veg — "veg thali" is a substring of "non-veg thali"
  { match: /non[\s-]*veg|main non/i, rank: 20 },
  { match: /main veg|(^|[^n-])veg thali/i, rank: 10 },
  { match: /^thali/i, rank: 30 },
  { match: /pizza/i, rank: 40 },
  { match: /momo/i, rank: 50 },
  { match: /noodle/i, rank: 60 },
  { match: /fast food/i, rank: 70 },
  { match: /roti/i, rank: 75 },
  { match: /puri/i, rank: 80 },
  { match: /datshi/i, rank: 90 },
  { match: /chilli|egg/i, rank: 100 },
  { match: /hot drink/i, rank: 110 },
  { match: /cold drink/i, rank: 120 },
  { match: /bar/i, rank: 200 },
];

export function guestCategorySortRank(category: string | null | undefined): number {
  const raw = String(category || "Menu").trim() || "Menu";
  if (/^all$/i.test(raw)) return 0;
  for (const row of CATEGORY_RANK) {
    if (row.match.test(raw)) return row.rank;
  }
  return 500 + raw.toLowerCase().charCodeAt(0);
}

export function sortGuestCategoryNames(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const ra = guestCategorySortRank(a);
    const rb = guestCategorySortRank(b);
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b, undefined, { sensitivity: "base" });
  });
}

export function isThaliCategory(category: string | null | undefined): boolean {
  return /thali/i.test(String(category || ""));
}
