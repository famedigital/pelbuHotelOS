export type AccountGroup = "direct_expense" | "indirect_expense" | "stock";

export type AccountHeadSeed = {
  department: string;
  name: string;
  accountGroup: AccountGroup;
  gstHintPct: number;
  sortOrder: number;
};

/** Hotel chart of accounts seeded on first use; staff can add more heads per department. */
export const DEFAULT_ACCOUNT_HEADS: readonly AccountHeadSeed[] = [
  { department: "Bar", name: "Drinks", accountGroup: "stock", gstHintPct: 5, sortOrder: 10 },
  { department: "Bar", name: "Soft drinks", accountGroup: "stock", gstHintPct: 5, sortOrder: 20 },
  { department: "Bar", name: "Water", accountGroup: "stock", gstHintPct: 5, sortOrder: 30 },
  { department: "Bar", name: "General", accountGroup: "direct_expense", gstHintPct: 5, sortOrder: 90 },
  { department: "Kitchen", name: "Veg", accountGroup: "direct_expense", gstHintPct: 0, sortOrder: 10 },
  { department: "Kitchen", name: "Meat", accountGroup: "direct_expense", gstHintPct: 0, sortOrder: 20 },
  { department: "Kitchen", name: "Grocery", accountGroup: "stock", gstHintPct: 5, sortOrder: 30 },
  { department: "Kitchen", name: "Gas", accountGroup: "direct_expense", gstHintPct: 5, sortOrder: 40 },
  { department: "Kitchen", name: "Fuel", accountGroup: "direct_expense", gstHintPct: 5, sortOrder: 50 },
  { department: "Kitchen", name: "Dairy", accountGroup: "direct_expense", gstHintPct: 0, sortOrder: 60 },
  { department: "Kitchen", name: "Egg", accountGroup: "direct_expense", gstHintPct: 0, sortOrder: 70 },
  { department: "Kitchen", name: "General", accountGroup: "direct_expense", gstHintPct: 5, sortOrder: 90 },
  { department: "HK", name: "Linen", accountGroup: "direct_expense", gstHintPct: 5, sortOrder: 10 },
  { department: "HK", name: "Cleaning chemicals", accountGroup: "direct_expense", gstHintPct: 5, sortOrder: 20 },
  { department: "HK", name: "Guest amenities", accountGroup: "stock", gstHintPct: 5, sortOrder: 30 },
  { department: "HK", name: "General", accountGroup: "direct_expense", gstHintPct: 5, sortOrder: 90 },
  { department: "Admin", name: "Utilities", accountGroup: "indirect_expense", gstHintPct: 0, sortOrder: 10 },
  { department: "Admin", name: "Repairs & maintenance", accountGroup: "indirect_expense", gstHintPct: 5, sortOrder: 20 },
  { department: "Admin", name: "Salaries", accountGroup: "indirect_expense", gstHintPct: 0, sortOrder: 30 },
  { department: "Admin", name: "Commission", accountGroup: "indirect_expense", gstHintPct: 0, sortOrder: 40 },
  { department: "Admin", name: "Marketing", accountGroup: "indirect_expense", gstHintPct: 5, sortOrder: 50 },
  { department: "Admin", name: "Bank charges", accountGroup: "indirect_expense", gstHintPct: 0, sortOrder: 60 },
  { department: "Admin", name: "GST and fees", accountGroup: "indirect_expense", gstHintPct: 0, sortOrder: 70 },
  { department: "Admin", name: "Other", accountGroup: "indirect_expense", gstHintPct: 0, sortOrder: 90 },
];

export const ACCOUNT_GROUP_LABEL: Record<AccountGroup, string> = {
  direct_expense: "Direct expense",
  indirect_expense: "Indirect expense",
  stock: "Stock purchase",
};

/** Normalised head name for duplicate checks ("  soft  Drinks " → "soft drinks"). */
export function normalizeHeadName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
