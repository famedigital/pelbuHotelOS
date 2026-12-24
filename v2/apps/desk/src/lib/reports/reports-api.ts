import type {
  ReportCatalogEntry,
  ReportCompareMode,
  ReportPayload,
} from "@hos-v2/domain/reports";
import { API_BASE, sessionBearer } from "../api";

export type ReportsCatalog = {
  property: { id: string; name: string; tpn: string | null };
  businessDate: string;
  reports: ReportCatalogEntry[];
};

export type ReportQuery = {
  from: string;
  to: string;
  compare: ReportCompareMode;
  filters?: Record<string, string>;
};

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function getJson<T>(path: string, signal?: AbortSignal): Promise<Result<T>> {
  const token = sessionBearer();
  if (!token) return { ok: false, error: "Sign in to open reports" };
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      headers: { authorization: `Bearer ${token}` },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return { ok: false, error: "ABORTED" };
    console.error("[reports-api] network error", { path, err });
    return { ok: false, error: "Network error — check the connection and retry" };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch (err) {
    console.error("[reports-api] invalid JSON", { path, status: res.status, err });
    return { ok: false, error: `Server returned ${res.status}` };
  }
  const b = body as { ok?: boolean; error?: string } & Record<string, unknown>;
  if (!res.ok || b.ok !== true) {
    return { ok: false, error: b.error ?? `Server returned ${res.status}` };
  }
  return { ok: true, data: body as T };
}

export async function fetchReportsCatalog(signal?: AbortSignal): Promise<Result<ReportsCatalog>> {
  return getJson<ReportsCatalog>("/v1/reports", signal);
}

export type NightAuditPack = {
  businessDate: string;
  sealed: boolean;
  snapshotId: string | null;
  rowHash: string | null;
  reports: ReportPayload[];
};

export async function fetchNightAuditPack(
  date: string,
  signal?: AbortSignal,
): Promise<Result<NightAuditPack>> {
  const r = await getJson<{ pack: NightAuditPack }>(
    `/v1/reports/night-pack?date=${encodeURIComponent(date)}`,
    signal,
  );
  return r.ok ? { ok: true, data: r.data.pack } : r;
}

export async function fetchReport(
  id: string,
  q: ReportQuery,
  signal?: AbortSignal,
): Promise<Result<ReportPayload>> {
  const params = new URLSearchParams({ from: q.from, to: q.to, compare: q.compare });
  for (const [k, v] of Object.entries(q.filters ?? {})) if (v) params.set(k, v);
  const r = await getJson<{ report: ReportPayload }>(
    `/v1/reports/${encodeURIComponent(id)}?${params.toString()}`,
    signal,
  );
  return r.ok ? { ok: true, data: r.data.report } : r;
}
