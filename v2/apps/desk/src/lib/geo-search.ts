import { apiGet } from "./api";

export type GeoPlaceHit = {
  placeId: string;
  label: string;
  lat: number;
  lng: number;
};

function placeSearchMessage(raw: string): string {
  if (raw.includes("/v1/geo/search") && raw.includes("not found")) {
    return "Place search is not on this API yet. The map pin already saved stays as it is.";
  }
  return raw;
}

export async function searchPropertyPlaces(
  query: string,
  signal?: AbortSignal,
  near?: string,
): Promise<{ ok: true; places: GeoPlaceHit[] } | { ok: false; error: string }> {
  const q = query.trim();
  if (q.length < 2) return { ok: true, places: [] };
  const nearParam = near?.trim() ? `&near=${encodeURIComponent(near.trim())}` : "";
  try {
    const res = await apiGet<{ ok: boolean; places?: GeoPlaceHit[]; error?: string }>(
      `/v1/geo/search?q=${encodeURIComponent(q)}${nearParam}`,
      { signal },
    );
    if (!res.ok) return { ok: false, error: placeSearchMessage(res.error || "Place search failed") };
    return { ok: true, places: res.places ?? [] };
  } catch (err) {
    if (signal?.aborted) return { ok: false, error: "SEARCH_ABORTED" };
    console.error("[geo-search] place search failed", err);
    const raw = err instanceof Error ? err.message : "Place search failed";
    return { ok: false, error: placeSearchMessage(raw) };
  }
}

export function osmPinEmbedUrl(lat: number, lng: number): string {
  const pad = 0.012;
  const bbox = [lng - pad, lat - pad, lng + pad, lat + pad].join("%2C");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lng}`;
}
