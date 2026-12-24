/** POS Counter — GoKora restaurant Counter (HospitalityTouchTill) on durable server checks (`hosp.*`). */
import { useCallback, useEffect, useState } from "react";
import { sessionPropertyId } from "../lib/api";
import { HospitalityTouchTill } from "./pos-hosp/HospitalityTouchTill";
import { RecentBillsSheet } from "./pos-hosp/RecentBillsSheet";
import "../styles/pos-hosp.css";

function useCompact(): boolean {
  const query = "(max-width: 900px)";
  const [compact, setCompact] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setCompact(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return compact;
}

export function PosPage() {
  const compact = useCompact();
  const propertyId = sessionPropertyId();
  const [recentOpen, setRecentOpen] = useState(false);
  const openRecent = useCallback(() => setRecentOpen(true), []);
  const closeRecent = useCallback(() => setRecentOpen(false), []);
  return (
    <div className="pos-hosp relative h-full min-h-0" data-testid="pos-counter">
      <HospitalityTouchTill propertyId={propertyId} compact={compact} onRecent={openRecent} />
      <RecentBillsSheet open={recentOpen} onClose={closeRecent} />
    </div>
  );
}
