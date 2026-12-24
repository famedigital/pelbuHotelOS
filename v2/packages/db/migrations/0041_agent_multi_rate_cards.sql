-- Same agent may hold several open rate cards. Booking picks which card to quote.
-- One open row per (property, agent, card). Historical closed rows stay.

DROP INDEX IF EXISTS v2.ux_agent_rate_card_open;
DROP INDEX IF EXISTS ux_agent_rate_card_open;

CREATE UNIQUE INDEX IF NOT EXISTS ux_agent_rate_card_open
  ON v2.agent_rate_card_links (property_id, agent_id, rate_card_id)
  WHERE valid_to IS NULL;
