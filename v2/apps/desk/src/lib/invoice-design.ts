/**
 * Factory hotel invoice design. Until a property saves a studio layout,
 * papers print this letterhead + sectioned body.
 */
import { z } from "zod";

export const invoiceDesignSchema = z
  .object({
    paper: z.enum(["a4", "80"]),
    showLogo: z.boolean(),
    showAddress: z.boolean(),
    showTpn: z.boolean(),
    showGstTpn: z.boolean(),
    showLicense: z.boolean(),
    showAccount: z.boolean(),
    showBankQr: z.boolean(),
    showEmail: z.boolean(),
    showSignatures: z.boolean(),
    footerNote: z.string().max(500),
  })
  .strict();

export type InvoiceDesign = z.infer<typeof invoiceDesignSchema>;

export const FACTORY_INVOICE_DESIGN: InvoiceDesign = {
  paper: "a4",
  showLogo: true,
  showAddress: true,
  showTpn: true,
  showGstTpn: true,
  showLicense: true,
  showAccount: true,
  showBankQr: true,
  showEmail: true,
  showSignatures: true,
  footerNote: "",
};

export function parseInvoiceDesign(raw: unknown): InvoiceDesign {
  const parsed = invoiceDesignSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...FACTORY_INVOICE_DESIGN };
}
