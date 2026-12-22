/** Channel-aware guest bill math — exact port from C:\GitHub\POS\lib\hospitality\bill.ts */
import type { ServiceChannel } from "./types";

export function roundNu(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Bhutan DRC GST 5% inclusive split. */
export function splitInclusive(grossNu: number, rate = 0.05) {
  const gross = roundNu(Math.max(0, grossNu));
  const net = roundNu(gross / (1 + rate));
  const gst = roundNu(gross - net);
  return { gross, net, gst };
}

/** Guest total. Food, service charge, package, and delivery fee are GST-inclusive. GST is not added again. */
export function guestBill(input: {
  foodNu: number;
  servicePct: number;
  serviceOn: boolean;
  channel: ServiceChannel;
  serviceOnTakeaway: boolean;
  serviceOnDelivery: boolean;
  deliveryFeeNu: number;
  deliveryOnBill: boolean;
  packageNu?: number;
}) {
  const foodNu = roundNu(Math.max(0, input.foodNu));
  const dine = input.channel === "dine-in";
  const away = input.channel === "takeaway" || input.channel === "pickup";
  const allow =
    input.serviceOn &&
    input.servicePct > 0 &&
    (dine || (away && input.serviceOnTakeaway) || (input.channel === "delivery" && input.serviceOnDelivery));
  const serviceNu = allow ? roundNu(foodNu * (input.servicePct / 100)) : 0;
  const packageNu = away ? roundNu(Math.max(0, input.packageNu || 0)) : 0;
  const deliveryNu =
    input.channel === "delivery" && input.deliveryOnBill
      ? roundNu(Math.max(0, input.deliveryFeeNu))
      : 0;
  const dueNu = roundNu(foodNu + serviceNu + packageNu + deliveryNu);
  const gstNu = splitInclusive(dueNu).gst;
  return { foodNu, serviceNu, packageNu, deliveryNu, gstNu, dueNu };
}
