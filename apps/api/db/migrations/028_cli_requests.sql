-- The browser keeps the draft. Receipts never store arguments or response bodies.
CREATE TABLE cli_requests (
    id text PRIMARY KEY,
    team_id text NOT NULL, user_id text NOT NULL,
    token_id text NOT NULL REFERENCES agent_tokens(id) ON DELETE CASCADE,
    command text NOT NULL, fingerprint text NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','executing','succeeded','failed','rejected')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes',
    decided_at timestamptz,
    http_status int,
    FOREIGN KEY(team_id,user_id) REFERENCES memberships(team_id,user_id) ON DELETE CASCADE
);
CREATE INDEX cli_requests_token_time ON cli_requests(token_id, created_at DESC);
CREATE INDEX cli_requests_cleanup ON cli_requests(created_at);
