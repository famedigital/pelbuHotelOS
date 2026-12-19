/** Dual-source stay validation — Innora vs catalog/off-network. */

export type StaySource = "innora" | "catalog" | "manual";

export type DualStayCreateInput = {
  source: StaySource;
  propertyId?: string | null;
  catalogHotelId?: string | null;
  propertyName: string;
  dzongkhag?: string | null;
  checkIn: string;
  checkOut: string;
};

export type DualStayCreateOk = {
  ok: true;
  source: StaySource;
  propertyId: string | null;
  catalogHotelId: string | null;
  holdStatus: "planned" | "external";
  propertyName: string;
  dzongkhag: string | null;
};

export type DualStayCreateErr = {
  ok: false;
  code:
    | "VALIDATION"
    | "INNORA_REQUIRES_PROPERTY"
    | "CATALOG_REQUIRES_HOTEL"
    | "DATES";
  error: string;
};

export function validateDualStayCreate(
  input: DualStayCreateInput,
): DualStayCreateOk | DualStayCreateErr {
  if (!input.checkIn || !input.checkOut || input.checkOut <= input.checkIn) {
    return {
      ok: false,
      code: "DATES",
      error: "checkOut must be after checkIn",
    };
  }
  const name = input.propertyName.trim();
  if (!name) {
    return { ok: false, code: "VALIDATION", error: "propertyName required" };
  }

  if (input.source === "innora") {
    if (!input.propertyId) {
      return {
        ok: false,
        code: "INNORA_REQUIRES_PROPERTY",
        error: "Innora stays require propertyId",
      };
    }
    return {
      ok: true,
      source: "innora",
      propertyId: input.propertyId,
      catalogHotelId: input.catalogHotelId ?? null,
      holdStatus: "planned",
      propertyName: name,
      dzongkhag: input.dzongkhag?.trim() || null,
    };
  }

  if (input.source === "catalog") {
    if (!input.catalogHotelId) {
      return {
        ok: false,
        code: "CATALOG_REQUIRES_HOTEL",
        error: "Catalog stays require catalogHotelId",
      };
    }
    return {
      ok: true,
      source: "catalog",
      propertyId: null,
      catalogHotelId: input.catalogHotelId,
      holdStatus: "external",
      propertyName: name,
      dzongkhag: input.dzongkhag?.trim() || null,
    };
  }

  // manual — named house, no inventory
  return {
    ok: true,
    source: "manual",
    propertyId: null,
    catalogHotelId: null,
    holdStatus: "external",
    propertyName: name,
    dzongkhag: input.dzongkhag?.trim() || null,
  };
}

export function canPlaceInnoraHold(source: StaySource, propertyId: string | null): boolean {
  return source === "innora" && Boolean(propertyId);
}
