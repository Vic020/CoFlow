ALTER TABLE assistant_behavior
  ADD COLUMN output_tokens integer NOT NULL DEFAULT 0 CHECK(output_tokens>=0),
  ADD COLUMN task_tokens integer NOT NULL DEFAULT 0 CHECK(task_tokens>=0);

-- Private, resumable work. No bearer credentials. Logout removes any live mandate.
CREATE TABLE assistant_tasks (
  id text PRIMARY KEY,
  team_id text NOT NULL, owner_id text NOT NULL,
  session_hash text NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('chat','context')),
  fingerprint text NOT NULL, config_id text NOT NULL, config_revision integer NOT NULL,
  input bytea NOT NULL, checkpoint bytea,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','stopping','stopped','failed','completed')),
  generation integer NOT NULL DEFAULT 0,
  progress jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(team_id,owner_id) REFERENCES memberships(team_id,user_id) ON DELETE CASCADE
);
CREATE INDEX assistant_tasks_owner ON assistant_tasks(team_id,owner_id,session_hash,updated_at DESC);
CREATE INDEX assistant_tasks_queue ON assistant_tasks(created_at) WHERE status='queued';
CREATE UNIQUE INDEX assistant_tasks_lane ON assistant_tasks(team_id,owner_id,kind) WHERE status IN ('running','stopping');
