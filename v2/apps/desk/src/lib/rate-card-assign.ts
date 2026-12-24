/**
 * An agent may hold several open rate cards. Adding a card does not drop the others.
 * MoU cards hold one agent.
 */

export type RateCardAssignKind = "public" | "personal" | "agent" | "mou" | "custom";

export type AgentCardLinks = Record<string, string[]>;

export function agentOpenCardIds(agentId: string, agentLinks: AgentCardLinks): string[] {
  return agentLinks[agentId] ?? [];
}

export function agentIsOnCard(
  agentId: string,
  cardId: string,
  agentLinks: AgentCardLinks,
): boolean {
  return agentOpenCardIds(agentId, agentLinks).includes(cardId);
}

export function mouCardOccupantId(
  cardId: string,
  agentLinks: AgentCardLinks,
  exceptAgentId?: string,
): string | null {
  for (const [agentId, linked] of Object.entries(agentLinks)) {
    if (agentId !== exceptAgentId && linked.includes(cardId)) return agentId;
  }
  return null;
}

export function assignBlockReason(input: {
  agentId: string;
  targetCardId: string;
  targetKind: RateCardAssignKind;
  agentLinks: AgentCardLinks;
  cardCode: (id: string) => string;
  agentName: (id: string) => string;
}): string | null {
  if (input.targetKind === "mou") {
    const occupant = mouCardOccupantId(input.targetCardId, input.agentLinks, input.agentId);
    if (occupant) {
      return `This MoU card already has ${input.agentName(occupant)}. One agent per MoU card.`;
    }
  }
  return null;
}

export function canTickAssign(input: {
  agentId: string;
  targetCardId: string;
  targetKind: RateCardAssignKind;
  agentLinks: AgentCardLinks;
}): boolean {
  return (
    assignBlockReason({
      ...input,
      cardCode: (id) => id,
      agentName: (id) => id,
    }) == null
  );
}

/** Cards FastBook offers after an agent is picked: linked cards, else PUBLIC. */
export function cardsForAgentPickup<T extends { id: string; kind: string; active: boolean }>(input: {
  agentId: string | null | undefined;
  agentLinks: AgentCardLinks;
  rateCards: T[];
}): T[] {
  const active = input.rateCards.filter((c) => c.active);
  const linkedIds = input.agentId ? agentOpenCardIds(input.agentId, input.agentLinks) : [];
  const linked = linkedIds
    .map((id) => active.find((c) => c.id === id))
    .filter((c): c is T => Boolean(c));
  if (linked.length > 0) return linked;
  const publicCard = active.find((c) => c.kind === "public") ?? active[0];
  return publicCard ? [publicCard] : [];
}

export function groupAgentLinks(
  links: Array<{ agentId: string; rateCardId: string }>,
): AgentCardLinks {
  const out: AgentCardLinks = {};
  for (const link of links) {
    const list = out[link.agentId] ?? [];
    if (!list.includes(link.rateCardId)) list.push(link.rateCardId);
    out[link.agentId] = list;
  }
  return out;
}
