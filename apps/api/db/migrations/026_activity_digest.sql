-- Sessions can be deleted on logout. Preserve the prior successful login
-- independently, and pin both boundaries to each individual browser session.
ALTER TABLE users ADD COLUMN last_login_at timestamptz;
ALTER TABLE sessions ADD COLUMN previous_login_at timestamptz;
UPDATE users u SET last_login_at=(SELECT max(created_at) FROM sessions WHERE user_id=u.id);
WITH prior AS (
 SELECT token_hash,lag(created_at) OVER (PARTITION BY user_id ORDER BY created_at,token_hash) AS previous FROM sessions
)
UPDATE sessions s SET previous_login_at=p.previous FROM prior p WHERE p.token_hash=s.token_hash;

-- One private board per membership. A new run replaces only successful sections.
CREATE TABLE activity_digests (
 team_id text NOT NULL, owner_id text NOT NULL,
 PRIMARY KEY(team_id,owner_id),
 FOREIGN KEY(team_id,owner_id) REFERENCES memberships(team_id,user_id) ON DELETE CASCADE,
 settings jsonb NOT NULL DEFAULT '{}', revision integer NOT NULL DEFAULT 0,
 next_at timestamptz, scheduled_through timestamptz,
 login_from timestamptz, login_to timestamptz, entered_through timestamptz,
 run jsonb, lease_until timestamptz, sections jsonb NOT NULL DEFAULT '{}',
 reviewed text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX activity_digest_due ON activity_digests(next_at) WHERE next_at IS NOT NULL;
CREATE FUNCTION record_digest_login() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT last_login_at INTO NEW.previous_login_at FROM users WHERE id=NEW.user_id FOR UPDATE;
 NEW.created_at := clock_timestamp();
 UPDATE users SET last_login_at=NEW.created_at WHERE id=NEW.user_id;
 UPDATE activity_digests SET login_from=COALESCE(login_from,NEW.previous_login_at,NEW.created_at-interval '24 hours'),
   login_to=NEW.created_at WHERE owner_id=NEW.user_id AND settings->>'login'='true';
 RETURN NEW;
END
$$;
CREATE TRIGGER activity_digest_login BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION record_digest_login();
