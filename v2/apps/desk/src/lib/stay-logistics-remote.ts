/** StayHub trip / diet / pax capture and the stay's POS consumption — both server truth. */
import { useCallback, useEffect, useRef, useState } from "react";
import { newIdempotencyKey, runCommandRaw } from "./api";

export type StayLogistics = {
  guideRegistryId: string | null;
  guideName: string | null;
  guidePhone: string | null;
  guideLicense: string | null;
  driverRegistryId: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehicleRegistryId: string | null;
  vehiclePlate: string | null;
  arrivalTime: string | null;
  arrivalFlight: string | null;
  pickupPoint: string | null;
  departureTime: string | null;
  departureFlight: string | null;
  dietTags: string[];
  allergyNote: string | null;
  agentId: string | null;
  agencyName: string | null;
  version: number;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type StayLogisticsPatch = Partial<Omit<StayLogistics, "version" | "updatedBy" | "updatedAt">>;

export type UpdateStayLogisticsInput = {
  bookingIds: string[];
  logistics?: StayLogisticsPatch;
  adults?: number | null;
  children?: number | null;
  guestPhone?: string | null;
  vip?: boolean;
};

export async function updateStayLogisticsRemote(
  input: UpdateStayLogisticsInput,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<
  | { ok: true; data: { bookingIds: string[]; logistics: Record<string, StayLogistics> } }
  | { ok: false; error: string }
> {
  return runCommandRaw("stay.updateLogistics", { ...input, idempotencyKey });
}

export type StayFnbItem = {
  name: string;
  qty: number;
  netUnit: number;
  lineNet: number;
  voided: boolean;
  station?: string | null;
  category?: string | null;
};

export type StayFnbOrder = {
  orderId: string;
  outletLabel: string;
  salePath: string | null;
  businessDate: string | null;
  settledAt: string | null;
  status: string;
  tender: string | null;
  folioLineId: string | null;
  net: number;
  total: number;
  items: StayFnbItem[];
};

export type StayFnb = {
  bookingId: string;
  orders: StayFnbOrder[];
  totals: { orders: number; items: number; net: number; total: number };
};

type FnbState =
  | { status: "idle" | "loading"; data: StayFnb | null; error: null }
  | { status: "ready"; data: StayFnb; error: null }
  | { status: "error"; data: StayFnb | null; error: string };

/**
 * Loads what the stay ate and drank. `refreshKey` changes (e.g. folio line count) trigger a reload,
 * so a room charge rung at the POS shows up the next time StayHub re-renders the folio.
 */
export function useStayFnb(bookingId: string | null | undefined, refreshKey: string | number) {
  const [state, setState] = useState<FnbState>({ status: "idle", data: null, error: null });
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!bookingId) {
      setState({ status: "idle", data: null, error: null });
      return;
    }
    const my = ++seq.current;
    setState((s) => ({ status: "loading", data: s.data, error: null }));
    const res = await runCommandRaw<StayFnb>("pos.ordersForBooking", { bookingId });
    if (my !== seq.current) return;
    if (!res.ok) {
      console.error("[stay-fnb] load failed", { bookingId, error: res.error });
      setState((s) => ({ status: "error", data: s.data, error: res.error }));
      return;
    }
    setState({ status: "ready", data: res.data, error: null });
  }, [bookingId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return { ...state, reload: load };
}

export function fnbOrdersByFolioLine(data: StayFnb | null): Map<string, StayFnbOrder> {
  const m = new Map<string, StayFnbOrder>();
  for (const o of data?.orders ?? []) if (o.folioLineId) m.set(o.folioLineId, o);
  return m;
}
