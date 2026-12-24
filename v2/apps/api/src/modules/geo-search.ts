/**
 * Property place search for the Floor Map pin.
 * Proxies OpenStreetMap Nominatim so the desk never calls it from the browser.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";

export type GeoPlaceHit = {
  placeId: string;
  label: string;
  lat: number;
  lng: number;
};

const querySchema = z.object({
  q: z.string().trim().min(2).max(80),
  near: z.string().trim().max(40).optional(),
});

const LODGING_WORDS = ["cottages", "cottage", "hotel", "resort", "lodge", "guesthouse", "farmstay"];

/** Extra lookups when the typed hotel name is missing or misspelled in OpenStreetMap. */
export function fallbackPlaceQueries(query: string, near?: string): string[] {
  const q = query.trim();
  const out: string[] = [];
  const push = (value: string) => {
    const next = value.trim().replace(/\s+/g, " ");
    if (next.length >= 2 && !out.includes(next) && next.toLowerCase() !== q.toLowerCase()) out.push(next);
  };
  if (!/bhutan/i.test(q)) push(`${q} Bhutan`);
  if (near?.trim()) push(`${q} ${near.trim()} Bhutan`);
  const lodging = LODGING_WORDS.find((word) => new RegExp(`\\b${word}\\b`, "i").test(q));
  if (lodging) {
    if (near?.trim()) push(`${lodging} ${near.trim()} Bhutan`);
    push(`${lodging} Bhutan`);
  }
  return out.slice(0, 3);
}

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "HotelOS-Desk/1.0 (floor-map; https://desk.innorahotel.com)";
const MIN_GAP_MS = 1100;

let lastNominatimAt = 0;
let nominatimChain: Promise<void> = Promise.resolve();

function asCoord(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function parseNominatimHits(raw: unknown): GeoPlaceHit[] {
  if (!Array.isArray(raw)) return [];
  const hits: GeoPlaceHit[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as {
      place_id?: unknown;
      display_name?: unknown;
      lat?: unknown;
      lon?: unknown;
    };
    const lat = asCoord(rec.lat);
    const lng = asCoord(rec.lon);
    const label = typeof rec.display_name === "string" ? rec.display_name.trim() : "";
    if (lat == null || lng == null || !label) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    const placeId =
      typeof rec.place_id === "number" || typeof rec.place_id === "string"
        ? String(rec.place_id)
        : `${lat},${lng}`;
    hits.push({ placeId, label, lat, lng });
    if (hits.length >= 6) break;
  }
  return hits;
}

async function waitForNominatimSlot(): Promise<void> {
  const run = nominatimChain.then(async () => {
    const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastNominatimAt));
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastNominatimAt = Date.now();
  });
  nominatimChain = run.catch(() => undefined);
  await run;
}

async function nominatimSearch(query: string, bhutanOnly: boolean): Promise<GeoPlaceHit[]> {
  await waitForNominatimSlot();
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "6");
  url.searchParams.set("addressdetails", "0");
  url.searchParams.set("q", query);
  if (bhutanOnly) url.searchParams.set("countrycodes", "bt");
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`PLACE_SEARCH_HTTP_${res.status}`);
  }
  const body: unknown = await res.json();
  return parseNominatimHits(body);
}

function mergeHits(primary: GeoPlaceHit[], extra: GeoPlaceHit[]): GeoPlaceHit[] {
  const seen = new Set(primary.map((hit) => hit.placeId));
  const out = [...primary];
  for (const hit of extra) {
    if (seen.has(hit.placeId)) continue;
    seen.add(hit.placeId);
    out.push(hit);
    if (out.length >= 6) break;
  }
  return out;
}

export async function searchPlaces(query: string, near?: string): Promise<GeoPlaceHit[]> {
  let hits = await nominatimSearch(query, true);
  if (hits.length === 0) hits = await nominatimSearch(query, false);
  if (hits.length > 0) return hits;
  for (const fallback of fallbackPlaceQueries(query, near)) {
    hits = mergeHits(hits, await nominatimSearch(fallback, true));
    if (hits.length > 0) return hits;
  }
  const town = near?.trim() ?? "";
  if (town.length >= 2) {
    hits = await nominatimSearch(`${town} Bhutan`, true);
    if (hits.length === 0) hits = await nominatimSearch(town, false);
  }
  return hits;
}

export async function registerGeoSearchRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/geo/search", async (req, reply) => {
    const claims = verifyDeskToken(bearerToken(req.headers.authorization));
    if (!claims) return reply.code(401).send({ ok: false, error: "Authentication required" });
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "Type at least 2 characters of the property name" });
    }
    try {
      const places = await searchPlaces(parsed.data.q, parsed.data.near);
      return { ok: true as const, places };
    } catch (err) {
      req.log.error({ err, propertyId: claims.propertyId }, "[geo/search]");
      return reply.code(502).send({ ok: false, error: "Place search is unavailable" });
    }
  });
}
