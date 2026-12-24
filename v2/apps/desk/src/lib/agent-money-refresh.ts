/** After an agent receipt, pull FO folios + agent ledger so Agents / statement match Bills. */
import { useCommercialStore } from "./commercial-store";
import { useExtrasStore } from "./extras-store";
import { useFrontOfficeStore } from "./front-office-store";
import type { VoucherResult } from "./party-ledger-remote";

export async function refreshAgentMoneyAfterReceipt(input?: {
  settlement?: VoucherResult["settlement"];
  auditMessage?: string;
}): Promise<void> {
  if (input?.settlement?.folios?.length) {
    useFrontOfficeStore.getState().applyAgencyLineAcks(
      input.settlement.folios,
      input.auditMessage ?? "Agent receipt posted",
    );
  }
  const fo = await useFrontOfficeStore.getState().hydrateFromApi();
  if (!fo.ok) console.error("[agent-money] FO hydrate failed", fo.error);
  const ledger = await useCommercialStore.getState().hydrateAgentLedger();
  if (!ledger.ok) console.error("[agent-money] ledger hydrate failed", ledger.error);
  useExtrasStore.getState().syncAgentFiscalFromStayFolios(useFrontOfficeStore.getState().stays);
}
