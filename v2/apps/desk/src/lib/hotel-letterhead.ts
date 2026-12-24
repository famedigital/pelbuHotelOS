import { isPunatshangchuCottagesPaper, PUNATSHANGCHU_STATIONERY } from "./punatshangchu-invoice";
import { resolveLogoSrc } from "./rate-share-remote";
import { readDeskProperty } from "./desk-session";
import { useSettingsStore } from "./settings-store";
import {
  invoiceDesignWithPropertyDefaults,
  parseInvoiceDesign,
  type InvoiceDesign,
} from "./invoice-design";

export type HotelLetterheadModel = {
  hotelName: string;
  locality: string;
  address: string;
  contact: string;
  tpn: string;
  gstTpn: string;
  license: string;
  bankName: string;
  bankAccount: string;
  accountLabel: string;
  email: string;
  logoSrc: string;
  bankQrSrc: string;
  design: InvoiceDesign;
};

function accountLabel(bankName: string): string {
  const n = bankName.trim().toLowerCase();
  if (!n || n.includes("bhutan") || n === "bob" || n.includes("bank of bhutan")) return "BoB A/c#";
  return `${bankName.trim()} A/c#`;
}

/** Cottage paper always uses the stationery mark cropped from the hotel PDF. Other hotels keep the Settings upload. */
export function resolveHotelLogoSrc(input: {
  logoUrl?: string | null;
  slug?: string | null;
  name?: string | null;
}): string {
  if (isPunatshangchuCottagesPaper({ slug: input.slug, name: input.name })) {
    return PUNATSHANGCHU_STATIONERY.logoSrc;
  }
  const uploaded = (input.logoUrl ?? "").trim();
  if (uploaded) return resolveLogoSrc(uploaded);
  return "";
}

export function hotelLetterheadFromStore(): HotelLetterheadModel {
  const s = useSettingsStore.getState();
  const desk = readDeskProperty();
  const puna = isPunatshangchuCottagesPaper({
    slug: desk?.slug,
    name: s.hotelName || desk?.name,
  });
  const hotelName = puna ? PUNATSHANGCHU_STATIONERY.hotelName : s.hotelName;
  const address = s.address.trim() || (puna ? PUNATSHANGCHU_STATIONERY.locality : "");
  const locality = [s.dzongkhag, "Bhutan"].filter(Boolean).join(" · ");
  const contact = s.phone.trim() || (puna ? PUNATSHANGCHU_STATIONERY.contact : "");
  const tpn = s.tpn.trim() || (puna ? PUNATSHANGCHU_STATIONERY.tpn : "");
  const gstTpn = s.gstTpn.trim() || (puna ? PUNATSHANGCHU_STATIONERY.gstTpn : "");
  const license = s.tradeLicense.trim() || (puna ? PUNATSHANGCHU_STATIONERY.license : "");
  const bankAccount = s.bnbAccountNo.trim() || (puna ? PUNATSHANGCHU_STATIONERY.bobAccount : "");
  const bankName = s.bankName.trim() || (puna ? "Bank of Bhutan" : "");
  const email = s.email.trim() || (puna ? PUNATSHANGCHU_STATIONERY.email : "");
  const logoSrc = resolveHotelLogoSrc({
    logoUrl: s.logoUrl,
    slug: desk?.slug,
    name: s.hotelName || desk?.name,
  });
  const bankQrSrc = s.bankQrUrl.trim() ? resolveLogoSrc(s.bankQrUrl) : "";
  return {
    hotelName,
    locality,
    address,
    contact,
    tpn,
    gstTpn,
    license,
    bankName,
    bankAccount,
    accountLabel: accountLabel(bankName),
    email,
    logoSrc,
    bankQrSrc,
    design: invoiceDesignWithPropertyDefaults(parseInvoiceDesign(s.invoiceDesign), puna),
  };
}
