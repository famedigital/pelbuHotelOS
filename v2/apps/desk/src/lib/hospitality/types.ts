export type ServiceChannel = "dine-in" | "takeaway" | "delivery" | "pickup";

export type TableRow = {
  id: string;
  name: string;
  seats: number;
  status: string;
};

export type MenuRow = {
  id: string;
  name: string;
  nameDz: string;
  priceNu: number;
  category: string;
  available: boolean;
  sellOnline: boolean;
  station: "kitchen" | "bar";
  imageUrl: string;
  /** Optional Hotel OS bar multi-UOM caption (pek / bottle on shared ml ledger). */
  stockLabel?: string;
  barcode?: string;
};

export type CheckLine = {
  id: string;
  menuItemId: string;
  name: string;
  qty: number;
  priceNu: number;
  note: string;
  station: "kitchen" | "bar";
  lineStatus: "pending" | "approved" | "rejected";
  firedQty: number;
  deliveredQty: number;
};

export type OpenCheck = {
  id: string;
  tableId: string | null;
  tableName: string;
  channel: ServiceChannel;
  status: string;
  covers: number;
  servicePct: number;
  deliveryNu: number;
  deliveryOnBill: boolean;
  guestPhone: string;
  createdAt: string;
  pendingCount: number;
  lines: CheckLine[];
};

export type KotSlip = {
  kind: "KOT" | "BOT";
  tableName: string;
  station: "kitchen" | "bar";
  items: string;
};

export type HospitalityPrefs = {
  tables: boolean;
  kot: boolean;
  roomCharge: boolean;
  serviceChargeTakeaway: boolean;
  serviceChargeDelivery: boolean;
  deliveryFeeNu: number;
  packageNu: number;
};

export type HospitalityBoot = {
  tables: TableRow[];
  checks: OpenCheck[];
  menu: MenuRow[];
  deliveryEnabled: boolean;
  prefs: HospitalityPrefs;
};

export type KotCard = {
  id: string;
  ticketNo: string;
  tableName: string;
  station: "kitchen" | "bar";
  status: "queued" | "doing" | "done";
  items: string;
  createdAt: string;
};
