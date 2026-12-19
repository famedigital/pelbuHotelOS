/** M10/M11 — public trip share viewer (HTML guest letter when present) */
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { GlassPanel } from "@hos-v2/ui";
import { API_BASE } from "../../lib/api";

type SharePayload = {
  tier: string;
  trip: Record<string, unknown> & {
    code?: string;
    clientName?: string;
    days?: Array<{ dayIndex: number; date: string; title: string; narrative: string }>;
    stays?: Array<{
      propertyName: string;
      checkIn: string;
      checkOut: string;
      mealPlan: string;
    }>;
  };
  guestHtml?: string;
};

function buildShareHtml(data: SharePayload): string {
  if (typeof data.guestHtml === "string" && data.guestHtml.includes("<html")) {
    return data.guestHtml;
  }
  const trip = data.trip;
  const days = Array.isArray(trip.days) ? trip.days : [];
  const stays = Array.isArray(trip.stays) ? trip.stays : [];
  const dayHtml = days
    .map(
      (d) =>
        `<section style="margin:1rem 0"><h3>Day ${(d.dayIndex ?? 0) + 1} · ${escape(d.date)} — ${escape(d.title)}</h3><p>${escape(d.narrative || "—")}</p></section>`,
    )
    .join("");
  const stayHtml = stays
    .map(
      (s) =>
        `<li><strong>${escape(s.propertyName)}</strong> · ${escape(s.checkIn)}→${escape(s.checkOut)} · ${escape(s.mealPlan)}</li>`,
    )
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escape(String(trip.code ?? "Trip"))}</title>
<style>body{font-family:Georgia,serif;max-width:720px;margin:2rem auto;color:#1a1a1a;line-height:1.45}
.eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:.7rem;color:#666}</style></head><body>
<p class="eyebrow">Shared · ${escape(data.tier)}</p>
<h1>${escape(String(trip.code ?? ""))} · ${escape(String(trip.clientName ?? "Guest"))}</h1>
${stayHtml ? `<h2>Stays</h2><ul>${stayHtml}</ul>` : ""}
<h2>Days</h2>${dayHtml || "<p>No days</p>"}
</body></html>`;
}

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function TripSharePage() {
  const { token } = useParams<{ token: string }>();
  const [error, setError] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ tier: string; code: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    void (async () => {
      try {
        const res = await fetch(
          `${API_BASE}/v1/agency/share/${encodeURIComponent(token)}`,
        );
        const json = (await res.json()) as {
          ok: boolean;
          error?: string;
          data?: SharePayload;
        };
        if (!json.ok || !json.data) {
          setError(json.error ?? "Share unavailable");
          return;
        }
        setMeta({
          tier: json.data.tier,
          code: String(json.data.trip.code ?? ""),
        });
        setHtml(buildShareHtml(json.data));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Network error");
      }
    })();
  }, [token]);

  return (
    <div className="min-h-dvh bg-[var(--hos-canvas)] p-4" data-testid="trip-share-page">
      <GlassPanel className="mx-auto max-w-4xl p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h1 className="m-0 text-[1.25rem] font-extrabold text-[var(--hos-ink)]">
            Trip share{meta?.code ? ` · ${meta.code}` : ""}
          </h1>
          {meta ? (
            <span className="text-[12px] text-[var(--hos-ink-3)]">Tier · {meta.tier}</span>
          ) : null}
          {html ? (
            <button
              type="button"
              className="rounded-md border border-[var(--hos-line)] px-3 py-1 text-[12px] font-semibold"
              onClick={() => {
                const w = window.open("", "_blank");
                if (w) {
                  w.document.write(html);
                  w.document.close();
                }
              }}
            >
              Print view
            </button>
          ) : null}
        </div>
        {error ? (
          <p className="mt-3 text-sm text-[var(--hos-ruby)]">{error}</p>
        ) : !html ? (
          <p className="mt-3 text-sm text-[var(--hos-ink-3)]">Loading…</p>
        ) : (
          <iframe
            title="Trip share letter"
            className="mt-2 min-h-[70vh] w-full rounded-lg border border-[var(--hos-line)] bg-white"
            srcDoc={html}
            sandbox="allow-same-origin"
          />
        )}
      </GlassPanel>
    </div>
  );
}
