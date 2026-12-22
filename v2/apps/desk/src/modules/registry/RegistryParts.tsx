import type { RegistryKind } from "@hos-v2/domain";
import { Badge } from "@hos-v2/ui";
import { BadgeCheck, CircleAlert, Ban, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchRegistryFileUrl, type RegistryBadgeDto, type RegistryFileMeta } from "../../lib/registry-remote";

export const REGISTRY_KIND_LABEL: Record<RegistryKind, { one: string; many: string }> = {
  agent: { one: "Agent", many: "Agents" },
  guide: { one: "Guide", many: "Guides" },
  driver: { one: "Driver", many: "Drivers" },
  vehicle: { one: "Vehicle", many: "Vehicles" },
};

export const DOC_KIND_LABEL: Record<string, string> = {
  photo: "Photo",
  license: "Licence",
  rsta: "RSTA / blue book",
  insurance: "Insurance",
  permit: "Permit",
  other: "Other",
};

export function RegistryBadge({ badge, className }: { badge: RegistryBadgeDto; className?: string }) {
  if (badge.tone === "verified") {
    return (
      <Badge tone="success" className={className} data-testid="registry-badge-verified">
        <BadgeCheck className="size-3.5" aria-hidden />
        {badge.label}
      </Badge>
    );
  }
  if (badge.tone === "blocked") {
    return (
      <Badge tone="danger" className={className}>
        <Ban className="size-3.5" aria-hidden />
        {badge.label}
      </Badge>
    );
  }
  return (
    <Badge tone="muted" className={className} data-testid="registry-badge-unverified">
      <CircleAlert className="size-3.5" aria-hidden />
      {badge.label}
    </Badge>
  );
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

/** Loads a registry file through the authorized endpoint and revokes the object URL on unmount. */
function useRegistryFileUrl(fileId: string | null, token: string | null): { url: string | null; error: string | null } {
  const [state, setState] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });
  useEffect(() => {
    if (!fileId) {
      setState({ url: null, error: null });
      return;
    }
    let cancelled = false;
    let created: string | null = null;
    void fetchRegistryFileUrl(fileId, token).then((res) => {
      if (cancelled) {
        if (res.ok) URL.revokeObjectURL(res.data);
        return;
      }
      if (res.ok) {
        created = res.data;
        setState({ url: res.data, error: null });
      } else {
        setState({ url: null, error: res.error });
      }
    });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [fileId, token]);
  return state;
}

export function RegistryAvatar({
  name,
  fileId,
  token,
  size = 48,
}: {
  name: string;
  fileId: string | null;
  token: string | null;
  size?: number;
}) {
  const { url } = useRegistryFileUrl(fileId, token);
  const style = { width: size, height: size };
  if (url) {
    return <img src={url} alt={name} style={style} className="shrink-0 rounded-2xl object-cover" />;
  }
  return (
    <div
      style={style}
      className="flex shrink-0 items-center justify-center rounded-2xl bg-[var(--hos-canvas-2)] text-sm font-bold text-[var(--hos-ink-2)]"
      aria-hidden
    >
      {initials(name)}
    </div>
  );
}

export function RegistryFileTile({ file, token }: { file: RegistryFileMeta; token: string | null }) {
  const isImage = file.mime.startsWith("image/");
  const { url, error } = useRegistryFileUrl(file.id, token);
  return (
    <a
      href={url ?? undefined}
      target="_blank"
      rel="noreferrer"
      className="hos-cell flex w-36 flex-col gap-1 rounded-xl p-2 text-[11px] text-[var(--hos-ink-2)] no-underline"
    >
      {isImage && url ? (
        <img src={url} alt={DOC_KIND_LABEL[file.docKind] ?? file.docKind} className="h-24 w-full rounded-lg object-cover" />
      ) : (
        <div className="flex h-24 w-full items-center justify-center rounded-lg bg-[var(--hos-canvas-2)]">
          <FileText className="size-8 text-[var(--hos-ink-3)]" aria-hidden />
        </div>
      )}
      <span className="font-semibold text-[var(--hos-ink)]">{DOC_KIND_LABEL[file.docKind] ?? file.docKind}</span>
      <span className="text-[10px] text-[var(--hos-ink-3)]">
        {error ?? `${Math.max(1, Math.round(file.bytes / 1024))} KB · ${file.createdAt.slice(0, 10)}`}
      </span>
    </a>
  );
}
