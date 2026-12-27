-- One monthly counter per shared model configuration. Keep the policy revision
-- separate so metering and limit changes never invalidate a verified model,
-- a scheduled run or an ongoing conversation. No prompts or identities logged.
ALTER TABLE assistant_configs
 ADD COLUMN budget_limit integer NOT NULL DEFAULT 0 CHECK (budget_limit BETWEEN 0 AND 1000000000),
 ADD COLUMN budget_revision bigint NOT NULL DEFAULT 1 CHECK (budget_revision > 0),
 ADD COLUMN budget_month date,
 ADD COLUMN budget_used bigint NOT NULL DEFAULT 0 CHECK (budget_used >= 0),
 ADD COLUMN budget_reported bigint NOT NULL DEFAULT 0 CHECK (budget_reported BETWEEN 0 AND budget_used),
 ADD COLUMN budget_tokens bigint NOT NULL DEFAULT 0 CHECK (budget_tokens >= 0),
 ADD CONSTRAINT assistant_team_budget_scope CHECK (
  owner_id IS NULL OR (budget_limit=0 AND budget_month IS NULL AND budget_used=0 AND budget_tokens=0)
 );
