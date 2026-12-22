-- Additive contact columns on v2.agents for DoT / setup wizard directory
ALTER TABLE v2.agents
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS website text;
