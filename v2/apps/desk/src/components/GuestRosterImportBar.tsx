import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import {
  matchRosterImport,
  parseRosterWorkbook,
  ROSTER_IMPORT_TEMPLATE_CSV,
  type RosterImportMatch,
  type RosterImportResult,
  type RosterImportStay,
} from "../lib/guest-roster-import";

type Props = {
  stays: RosterImportStay[];
  disabled?: boolean;
  applyLabel?: string;
  onApply: (matches: RosterImportMatch[]) => Promise<void> | void;
};

export function GuestRosterImportBar({
  stays,
  disabled,
  applyLabel = "Apply to roster",
  onApply,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<RosterImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  const downloadTemplate = () => {
    const blob = new Blob([ROSTER_IMPORT_TEMPLATE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "guest-id-roster.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFile = async (file: File) => {
    setBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const rows = await parseRosterWorkbook(buffer, file.name);
      const result = matchRosterImport(rows, stays);
      setPreview(result);
      if (result.matches.length === 0) {
        toast.error("No roster rows matched these rooms");
      } else {
        toast.success(`Matched ${result.matches.length} room${result.matches.length === 1 ? "" : "s"}`);
      }
    } catch (err) {
      console.error("[roster-import] parse failed", err);
      toast.error(err instanceof Error ? err.message : "Could not read that file");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || busy}
          data-testid="guest-roster-import"
          onClick={() => inputRef.current?.click()}
        >
          {busy ? "Reading…" : "Import Excel / CSV"}
        </Button>
        <Button size="sm" variant="ghost" onClick={downloadTemplate}>
          ID template
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void onFile(file);
          }}
        />
      </div>
      {preview ? (
        <div
          className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] p-2.5 text-[12px]"
          data-testid="guest-roster-import-preview"
        >
          <p className="m-0 font-semibold text-[var(--hos-ink)]">
            Matched {preview.matches.length} · unmatched {preview.unmatched.length} · skipped{" "}
            {preview.skipped.length}
          </p>
          {preview.unmatched.length > 0 ? (
            <p className="m-0 mt-1 text-[var(--hos-ink-3)]">
              Unmatched:{" "}
              {preview.unmatched
                .slice(0, 4)
                .map((r) => r.guestName || r.roomNumber || r.confirmationNo || "row")
                .join(", ")}
            </p>
          ) : null}
          {preview.skipped.length > 0 ? (
            <p className="m-0 mt-1 text-[var(--hos-ruby)]">{preview.skipped[0]?.reason}</p>
          ) : null}
          <div className="mt-2 flex gap-1.5">
            <Button
              size="sm"
              disabled={preview.matches.length === 0 || busy}
              onClick={() => {
                void (async () => {
                  setBusy(true);
                  try {
                    await onApply(preview.matches);
                    setPreview(null);
                  } catch (err) {
                    console.error("[roster-import] apply failed", err);
                    toast.error(err instanceof Error ? err.message : "Import apply failed");
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            >
              {applyLabel}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
