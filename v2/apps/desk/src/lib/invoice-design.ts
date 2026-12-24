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
    preparedByName: z.string().max(80),
    preparedByDesignation: z.string().max(80),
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
  preparedByName: "",
  preparedByDesignation: "",
};

/** Punatshangchu Cottages paper uses this manager until Invoice Design is saved. */
export const PUNATSHANGCHU_PREPARED_BY = {
  name: "DN Sharma",
  designation: "MANAGER",
} as const;

export function parseInvoiceDesign(raw: unknown): InvoiceDesign {
  const merged =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? { ...FACTORY_INVOICE_DESIGN, ...(raw as Record<string, unknown>) }
      : FACTORY_INVOICE_DESIGN;
  const parsed = invoiceDesignSchema.safeParse(merged);
  return parsed.success ? parsed.data : { ...FACTORY_INVOICE_DESIGN };
}

export function invoiceDesignWithPropertyDefaults(
  design: InvoiceDesign,
  punatshangchuPaper: boolean,
): InvoiceDesign {
  if (!punatshangchuPaper) return design;
  return {
    ...design,
    preparedByName: design.preparedByName.trim() || PUNATSHANGCHU_PREPARED_BY.name,
    preparedByDesignation:
      design.preparedByDesignation.trim() || PUNATSHANGCHU_PREPARED_BY.designation,
  };
}
