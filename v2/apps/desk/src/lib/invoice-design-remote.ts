import { newIdempotencyKey, runCommandRaw, sessionPropertyId } from "./api";
import { FACTORY_INVOICE_DESIGN, parseInvoiceDesign, type InvoiceDesign } from "./invoice-design";
import { useSettingsStore } from "./settings-store";

export async function loadInvoiceDesign(): Promise<InvoiceDesign> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ...FACTORY_INVOICE_DESIGN };
  const res = await runCommandRaw<{ design: unknown }>("settings.invoiceDesignGet", { propertyId });
  if (!res.ok) {
    console.error("[invoice-design] load failed", res.error);
    return parseInvoiceDesign(useSettingsStore.getState().invoiceDesign);
  }
  const design = parseInvoiceDesign(res.data.design ?? FACTORY_INVOICE_DESIGN);
  useSettingsStore.getState().setInvoiceDesign(res.data.design ? design : null);
  return res.data.design ? design : { ...FACTORY_INVOICE_DESIGN };
}

export async function saveInvoiceDesign(design: InvoiceDesign): Promise<{ ok: true } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active property selected" };
  const res = await runCommandRaw<{ design: InvoiceDesign }>("settings.invoiceDesignSave", {
    propertyId,
    design,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return res;
  useSettingsStore.getState().setInvoiceDesign(res.data.design);
  return { ok: true };
}
