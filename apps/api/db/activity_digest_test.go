package migrations

import "testing"

func TestDigestUpgradePreservesSessionsAndKeepsAutomationOff(t *testing.T) {
	pool := databaseBeforeMigration(t, "migrations/026_")
	ctx := t.Context()
	// Use the pre-upgrade write shape both before and after migration.
	const insert = `INSERT INTO sessions(token_hash,user_id,team_id,expires_at)
	 VALUES('new','owner','team',now()+interval '1 day')`
	_, err := pool.Exec(ctx, `INSERT INTO users(id,email,name,password_hash)
	 VALUES('owner','owner@example.test','Owner','unused'),('guest','guest@example.test','Guest','unused');
	 INSERT INTO teams(id,name) VALUES('team','Synthetic');
	 INSERT INTO memberships(team_id,user_id,role) VALUES('team','owner','admin'),('team','guest','member');
	 INSERT INTO sessions(token_hash,user_id,team_id,expires_at,created_at) VALUES
	 ('first','owner','team',now()+interval '1 day','2026-12-01T00:00:00Z'),
	 ('other','guest','team',now()+interval '1 day','2026-12-02T00:00:00Z'),
	 ('last','owner','team',now()+interval '1 day','2026-12-03T00:00:00Z');
	 INSERT INTO reports(id,team_id,author_id,source_id,title)
	 VALUES('prior','team','owner','sample','Previous release')`)
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err = Apply(ctx, pool); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = pool.Exec(ctx, insert); err != nil {
		t.Fatal(err)
	}
	var ok bool
	err = pool.QueryRow(ctx, `SELECT
	  (SELECT count(*)=4 FROM sessions)
	  AND (SELECT count(*)=2 FROM sessions WHERE previous_login_at IS NULL)
	  AND (SELECT previous_login_at='2026-12-01T00:00:00Z' FROM sessions WHERE token_hash='last')
	  AND (SELECT previous_login_at='2026-12-03T00:00:00Z' AND s.created_at=u.last_login_at
	    FROM sessions s JOIN users u ON s.user_id=u.id WHERE token_hash='new')
	  AND EXISTS(SELECT FROM reports WHERE id='prior' AND title='Previous release')
	  AND NOT EXISTS(SELECT FROM activity_digests)`).Scan(&ok)
	if err != nil || !ok {
		t.Fatalf("unexpected session boundaries, data change or automatic enrollment: %v", err)
	}
}
