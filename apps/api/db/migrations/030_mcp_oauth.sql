-- Existing connections keep their encrypted bearer (including anonymous MCP).
-- OAuth credentials and pinned server endpoints share a single sealed envelope.
ALTER TABLE assistant_mcp_connections
  ADD COLUMN auth_type text NOT NULL DEFAULT 'bearer' CHECK (auth_type IN ('bearer','oauth')),
  ADD COLUMN oauth_client_id text NOT NULL DEFAULT '',
  ADD COLUMN oauth_scope text NOT NULL DEFAULT '',
  ADD COLUMN oauth_issuer text NOT NULL DEFAULT '',
  ADD COLUMN oauth_status text NOT NULL DEFAULT 'disconnected'
    CHECK (oauth_status IN ('disconnected','connected','revoked')),
  ADD COLUMN oauth_expires_at timestamptz,
  ADD COLUMN oauth_refreshable boolean NOT NULL DEFAULT false,
  ADD COLUMN oauth_revocable boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT mcp_oauth_client CHECK ((auth_type='oauth') = (oauth_client_id<>''));

-- Only one live PKCE attempt per connection. Save a digest of the state and
-- browser session, never an authorization code or plaintext verifier.
CREATE TABLE assistant_mcp_oauth_flows (
  connection_id text PRIMARY KEY REFERENCES assistant_mcp_connections(id) ON DELETE CASCADE,
  team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  session_hash text NOT NULL,
  state_hash text NOT NULL UNIQUE,
  secret bytea NOT NULL,
  expires_at timestamptz NOT NULL
);
