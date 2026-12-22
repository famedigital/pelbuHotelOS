/** POS Counter — GoKora restaurant Counter (HospitalityTouchTill) on durable server checks (`hosp.*`). */
import { useEffect, useState } from "react";
import { sessionPropertyId } from "../lib/api";
import { HospitalityTouchTill } from "./pos-hosp/HospitalityTouchTill";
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
  return (
    <div className="pos-hosp h-full min-h-0" data-testid="pos-counter">
      <HospitalityTouchTill propertyId={propertyId} compact={compact} />
    </div>
  );
}
