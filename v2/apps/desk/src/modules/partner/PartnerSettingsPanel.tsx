/**
 * M01 — Travel Agent OS org settings (read-only members + hotel links).
 */
import { useEffect, useState } from "react";
import { Badge, GlassPanel } from "@hos-v2/ui";
import { runCommand } from "../../lib/api";

type OrgProfile = {
  id: string;
  slug: string;
  name: string;
  status: "active" | "suspended";
};

type MemberRow = {
  id: string;
  displayName: string;
  role: string;
  status: string;
  isPrimary: boolean;
};

type HotelLink = {
  propertyId: string;
  propertyName: string;
  agentId: string;
  status: "active";
};

export function PartnerSettingsPanel() {
  const [org, setOrg] = useState<OrgProfile | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [links, setLinks] = useState<HotelLink[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      const [orgRes, memRes, linkRes] = await Promise.all([
        runCommand<OrgProfile>("agency.org.get", {}, { bufferOffline: false }),
        runCommand<{ members: MemberRow[] }>(
          "agency.org.members.list",
          {},
          { bufferOffline: false },
        ),
        runCommand<{ links: HotelLink[] }>(
          "agency.org.hotelLinks.list",
          {},
          { bufferOffline: false },
        ),
      ]);
      if (cancelled) return;
      if (!orgRes.ok) {
        setError(orgRes.error);
        setOrg(null);
        setMembers([]);
        setLinks([]);
        setLoading(false);
        return;
      }
      setOrg(orgRes.data);
      setMembers(memRes.ok ? memRes.data.members : []);
      setLinks(linkRes.ok ? linkRes.data.links : []);
      if (!memRes.ok || !linkRes.ok) {
        setError(
          [!memRes.ok ? memRes.error : null, !linkRes.ok ? linkRes.error : null]
            .filter(Boolean)
            .join(" · ") || null,
        );
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <GlassPanel className="p-4" data-testid="partner-settings-loading">
        <p className="m-0 text-sm text-[var(--hos-ink-3)]">Loading organisation…</p>
      </GlassPanel>
    );
  }

  if (error && !org) {
    return (
      <GlassPanel className="p-4" data-testid="partner-settings-error">
        <h2 className="m-0 text-[1.1rem] font-bold text-[var(--hos-ink)]">
          Organisation
        </h2>
        <p className="mt-2 text-sm text-[var(--hos-ruby)]">{error}</p>
        <p className="mt-1 text-[12px] text-[var(--hos-ink-3)]">
          Sign out and sign in again after agency membership is seeded. If this
          persists, desk ops must link your login to an agency org.
        </p>
      </GlassPanel>
    );
  }

  return (
    <div className="grid gap-4" data-testid="partner-settings">
      <GlassPanel className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 text-[1.15rem] font-extrabold tracking-tight text-[var(--hos-ink)]">
            {org?.name ?? "Organisation"}
          </h2>
          {org ? <Badge tone="vip">{org.slug}</Badge> : null}
          {org ? (
            <Badge tone={org.status === "active" ? "success" : "danger"}>
              {org.status}
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 text-[12px] text-[var(--hos-ink-3)]">
          Travel Agent OS tenant · settings are agency-scoped (not hotel property).
        </p>
      </GlassPanel>

      <GlassPanel className="p-4">
        <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Members
        </h3>
        {members.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--hos-ink-3)]">No members linked yet.</p>
        ) : (
          <ul className="mt-2 m-0 grid list-none gap-2 p-0">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
              >
                <span className="font-semibold text-[var(--hos-ink)]">
                  {m.displayName}
                  {m.isPrimary ? (
                    <span className="ml-2 text-[10px] font-bold uppercase text-[var(--hos-brass-ink)]">
                      Primary
                    </span>
                  ) : null}
                </span>
                <span className="text-[12px] text-[var(--hos-ink-2)]">
                  {m.role} · {m.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </GlassPanel>

      <GlassPanel className="p-4">
        <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Innora hotel links
        </h3>
        {links.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--hos-ink-3)]">
            No MoU hotel links on this org yet.
          </p>
        ) : (
          <ul className="mt-2 m-0 grid list-none gap-2 p-0">
            {links.map((l) => (
              <li
                key={`${l.propertyId}-${l.agentId}`}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm text-[var(--hos-ink)]"
              >
                <strong>{l.propertyName}</strong>
                <span className="ml-2 font-mono text-[11px] text-[var(--hos-ink-3)]">
                  {l.propertyId.slice(0, 8)}…
                </span>
              </li>
            ))}
          </ul>
        )}
      </GlassPanel>

      {error ? (
        <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">Partial load: {error}</p>
      ) : null}
    </div>
  );
}
