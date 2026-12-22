import type { RoomTypeCode } from "./commercial-store";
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
let mediaState: { propertyId: string; media: RoomTypeMedia[] } = { propertyId: "", media: [] };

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
    logoUrl: s.logoUrl,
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

function currentMedia(): RoomTypeMedia[] {
  const propertyId = useSettingsStore.getState().profilePropertyId ?? "";
  if (mediaState.propertyId !== propertyId) mediaState = { propertyId, media: [] };
  return mediaState.media;
}

export function getRoomTypeMedia(): RoomTypeMedia[] {
  return currentMedia().map((m) => ({ ...m, photos: [...m.photos] }));
}

export function setRoomTypePhotos(typeCode: RoomTypeCode, photos: string[], label = typeCode): void {
  const media = currentMedia();
  const hit = media.find((m) => m.typeCode === typeCode);
  mediaState.media = hit
    ? media.map((m) => (m.typeCode === typeCode ? { ...m, photos: [...photos] } : m))
    : [...media, { typeCode, label, photos: [...photos] }];
}

export function photosForType(typeCode: RoomTypeCode): string[] {
  return currentMedia().find((m) => m.typeCode === typeCode)?.photos ?? [];
}
