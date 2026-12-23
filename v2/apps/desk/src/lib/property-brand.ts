import type { RoomTypeCode } from "./commercial-store";
import { rateSheetPhotoUrls, useRoomPhotoStore } from "./room-photo-store";
import { resolveLogoSrc } from "./rate-share-remote";
import { useSettingsStore } from "./settings-store";

/** Property identity for rate sheets / print — always the signed-in hotel's server profile. */
export type PropertyBrand = {
  propertyId: string;
  name: string;
  legalName: string;
  tagline: string;
  addressLines: string[];
  phone: string;
  email: string;
  website: string;
  /** Public logo URL or data URL; empty → print shows the hotel name only */
  logoUrl: string;
  /** Dzongkhag / city for footer */
  locality: string;
};

export type RoomTypeMedia = {
  typeCode: RoomTypeCode;
  label: string;
  /** 0–N photo URLs; empty → print placeholder */
  photos: string[];
};

let brandOverride: Partial<PropertyBrand> & { propertyId?: string } = {};

export function getPropertyBrand(): PropertyBrand {
  const s = useSettingsStore.getState();
  const propertyId = s.profilePropertyId ?? "";
  const override = brandOverride.propertyId === propertyId ? brandOverride : {};
  const addressLines = s.address
    .split(/\r?\n|,\s*/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (s.dzongkhag && !addressLines.some((l) => l.includes(s.dzongkhag))) addressLines.push(s.dzongkhag);
  addressLines.push("Kingdom of Bhutan");
  const base: PropertyBrand = {
    propertyId,
    name: s.hotelName,
    legalName: s.hotelName,
    tagline: s.dzongkhag ? `${s.hotelName} · ${s.dzongkhag}` : s.hotelName,
    addressLines,
    phone: s.phone,
    email: s.email,
    website: "",
    logoUrl: resolveLogoSrc(s.logoUrl),
    locality: s.dzongkhag,
  };
  return { ...base, ...override, propertyId, addressLines: [...(override.addressLines ?? base.addressLines)] };
}

/** Session-only tweak for one share/print (e.g. tagline); keyed to the current hotel. */
export function setPropertyBrand(patch: Partial<PropertyBrand>): PropertyBrand {
  const propertyId = useSettingsStore.getState().profilePropertyId ?? "";
  brandOverride = {
    ...(brandOverride.propertyId === propertyId ? brandOverride : {}),
    ...patch,
    propertyId,
  };
  return getPropertyBrand();
}

/** Room photos uploaded in Settings ? Rooms & Floors, for the signed-in hotel only. */
export function getRoomTypeMedia(): RoomTypeMedia[] {
  const st = useRoomPhotoStore.getState();
  const propertyId = useSettingsStore.getState().profilePropertyId ?? "";
  if (propertyId && st.propertyId !== propertyId) return [];
  const byCode = new Map<string, string>();
  for (const p of st.photos) if (!byCode.has(p.typeCode)) byCode.set(p.typeCode, p.typeName);
  return [...byCode].map(([typeCode, label]) => ({
    typeCode,
    label,
    photos: rateSheetPhotoUrls(st.photos, typeCode),
  }));
}

export function photosForType(typeCode: RoomTypeCode): string[] {
  const st = useRoomPhotoStore.getState();
  const propertyId = useSettingsStore.getState().profilePropertyId ?? "";
  if (propertyId && st.propertyId !== propertyId) return [];
  return rateSheetPhotoUrls(st.photos, typeCode);
}
