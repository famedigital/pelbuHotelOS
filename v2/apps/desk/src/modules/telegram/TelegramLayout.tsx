import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { hermesOverview, type HermesOverview } from "../../lib/hermes-remote";
import { PairWizard } from "./PairWizard";
import { TelegramDeskFrame } from "./TelegramDeskFrame";
import { TelegramOverviewContext } from "./telegram-context";

export function TelegramLayout() {
  const [overview, setOverview] = useState<HermesOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [pairOpen, setPairOpen] = useState(false);
  const [autoPairTried, setAutoPairTried] = useState(false);

  const refresh = useCallback(async () => {
    const ov = await hermesOverview();
    if (ov.ok) {
      setOverview(ov.data);
      setLoadError(null);
    } else {
      setLoadError(ov.error);
      toast.error(ov.error);
    }
    setBooting(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (autoPairTried || !overview) return;
    if (overview.pairedChats === 0) {
      setPairOpen(true);
      setAutoPairTried(true);
    }
  }, [overview, autoPairTried]);

  return (
    <TelegramOverviewContext.Provider
      value={{ overview, setOverview, refresh }}
    >
      {booting && !overview ? (
        <div className="hos-cell flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-xl p-8 text-center">
          <p className="m-0 text-sm font-medium text-[var(--hos-ink)]">Loading Innora Bot…</p>
          <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">
            Pulling paired chats and webhook status from the API.
          </p>
        </div>
      ) : loadError && !overview ? (
        <div className="hos-cell flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-xl p-8 text-center">
          <p className="m-0 text-sm font-medium text-[var(--hos-ink)]">Telegram console unavailable</p>
          <p className="m-0 max-w-sm text-[12px] text-[var(--hos-ink-3)]">{loadError}</p>
          <button
            type="button"
            className="hos-btn-ink rounded-full px-3 py-1.5 text-[12px] font-semibold text-white"
            onClick={() => {
              setBusy(true);
              setBooting(true);
              void refresh().finally(() => setBusy(false));
            }}
          >
            Retry
          </button>
        </div>
      ) : (
        <TelegramDeskFrame
          busy={busy}
          onRefresh={() => {
            setBusy(true);
            void refresh().finally(() => setBusy(false));
          }}
          onPair={() => setPairOpen(true)}
        />
      )}
      <PairWizard
        open={pairOpen}
        onClose={() => setPairOpen(false)}
        onPaired={() => {
          void refresh();
        }}
      />
    </TelegramOverviewContext.Provider>
  );
}
