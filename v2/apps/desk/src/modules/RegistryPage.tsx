import type { RegistryKind } from "@hos-v2/domain";
import { Badge, GlassPanel, MorphTabs, ModuleFrame, StatusLegend } from "@hos-v2/ui";
import { useState } from "react";
import { useEnterpriseOpsStore } from "../lib/enterprise-ops-store";
import { MarketplaceDeskPanel } from "./field/MarketplaceDeskPanel";
import { RegistryDirectory } from "./registry/RegistryDirectory";

function daysUntil(ymd: string): number {
  const a = new Date(`${ymd}T12:00:00`).getTime();
  return Math.ceil((a - Date.now()) / 86400000);
}

type Tab = "marketplace" | RegistryKind;

export function RegistryPage() {
  const [tab, setTab] = useState<Tab>("agent");
  const amc = useEnterpriseOpsStore((s) => s.amc);
  const amcAlerts = amc.filter((c) => daysUntil(c.endsOn) <= c.alertDays);

  return (
    <ModuleFrame
      title="Partner Registry"
      description="National agents · guides · drivers · vehicles — shared by every Innora hotel, verified by Innora"
      actions={
        <StatusLegend
          dense
          items={[
            { id: "verified", label: "Verified by Innora", swatch: "var(--hos-emerald)" },
            { id: "unverified", label: "Unverified", swatch: "var(--hos-ink-3)" },
            { id: "blocked", label: "Suspended", swatch: "var(--hos-ruby)" },
          ]}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="m-0 text-2xl font-bold text-[var(--hos-ink)]">Partner Registry</h1>
            <Badge tone="default" className="border border-[var(--hos-primary)]">
              National
            </Badge>
          </div>
          <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
            Find a partner, use them at this hotel, or add a new one. Additions stay Unverified until Innora checks the
            licence, photo and contact.
          </p>
        </div>

        {amcAlerts.length > 0 ? (
          <GlassPanel className="p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone="vip">AMC renewals</Badge>
              {amcAlerts.map((c) => (
                <span key={c.id} className="text-[var(--hos-ink-2)]">
                  {c.assetKind} · {c.endsOn}
                </span>
              ))}
            </div>
          </GlassPanel>
        ) : null}

        <MorphTabs
          glowId="activeTabGlow"
          value={tab}
          onChange={setTab}
          size="md"
          className="w-fit"
          items={[
            { id: "agent", label: "Agents" },
            { id: "guide", label: "Guides" },
            { id: "driver", label: "Drivers" },
            { id: "vehicle", label: "Vehicles" },
            { id: "marketplace", label: "Find & requests" },
          ]}
        />

        {tab === "marketplace" ? (
          <MarketplaceDeskPanel postedBy="hotel" posterLabel="Front office" />
        ) : (
          <RegistryDirectory key={tab} kind={tab} />
        )}
      </div>
    </ModuleFrame>
  );
}
