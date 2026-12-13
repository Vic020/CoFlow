package httpapi

import (
	"coflow/api/internal/assistant"
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestActivityDigestSessionAndPartialRefresh(t *testing.T) {
	owner, guest, repo := assistantFixture(t, "", nil)
	ctx := t.Context()
	const path = "/api/v1/assistant/activity-digest"
	get := func(c *authClient) map[string]any { return c.call("GET", path, nil, 200) }
	initial := get(owner)
	if initial["previous"] != nil || initial["run"] != nil {
		t.Fatal("unexpected automatic run")
	}
	config := configureAI(owner, "personal")
	revision := owner.call("GET", "/api/v1/assistant/configs", nil, 200)["items"].([]any)[0].(map[string]any)["revision"]
	options := map[string]any{"config_id": config, "config_revision": revision, "login": true, "daily": true, "clock": "08:00", "zone": "Asia/Shanghai"}
	guest.call("PUT", path+"/settings", options, 404)
	owner.call("PUT", path+"/settings", options, 200)
	owner.call("PUT", path+"/settings", options, 409)
	report := owner.call("POST", "/api/v1/reports", map[string]any{"title": "Review design", "body": "Draft ready", "source_id": store.ID()}, 200)
	guest.call("POST", "/api/v1/reports/"+report["id"].(string)+"/comments", map[string]any{"body": "Please verify"}, 201)
	guest.call("POST", "/api/v1/todos", map[string]any{"title": "Check samples", "operation_id": store.ID(), "source_id": store.ID(), "column_id": "backlog"}, 200)
	owner.call("POST", "/api/v1/context", map[string]any{"title": "Team note", "body": "Included in this login interval", "kind": "document", "state": "active", "visibility": "team", "source_id": store.ID(), "operation_id": store.ID()}, 200)
	owner.call("POST", "/api/v1/auth/logout", nil, 200)
	owner.call("POST", "/api/v1/auth/login", map[string]any{"email": "assistant-owner@example.test", "password": "synthetic-password-123"}, 200)
	after := get(owner)
	if after["previous"] != initial["login"] || after["pending"] != true {
		t.Fatal("logout lost previous boundary", after)
	}
	owner.call("POST", "/api/v1/reports", map[string]any{"title": "After login", "body": "Subsequent", "source_id": store.ID()}, 200)
	broken := false
	failSome := false
	calls := 0
	client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["tools"] != nil {
			t.Fatal("invalid request or tools enabled")
		}
		content := `{"priority":"highlight","title":"Review","summary":"Work completed","next":"Check evidence","primary":1}`
		var part struct{ Module string }
		messages := body["messages"].([]any)
		if err := json.Unmarshal([]byte(messages[len(messages)-1].(map[string]any)["content"].(string)), &part); err != nil {
			t.Fatal(err)
		}
		if broken || (failSome && (part.Module == "timeline" || part.Module == "discussion")) {
			content = "not a summary"
		}
		result, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": content}}}})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(result)))}, nil
	})}
	s := assistant.Service{Identity: identity.New(repo.Pool()), Workspace: &workspace.Service{Pool: repo.Pool()}, Pool: repo.Pool(), Key: base64.StdEncoding.EncodeToString(make([]byte, 32)), Client: client}
	tick := func() {
		t.Helper()
		if err := s.DigestTick(ctx); err != nil {
			t.Fatal(err)
		}
	}
	tick()
	b := get(owner)
	if b["run"].(map[string]any)["state"] != "done" || calls < 4 {
		t.Fatal("generation", b, calls)
	}
	section := func(b map[string]any, m string) map[string]any {
		return b["sections"].(map[string]any)[m].(map[string]any)
	}
	if section(b, "context")["count"] != float64(1) || section(b, "timeline")["count"] != float64(1) || section(b, "discussion")["count"] != float64(1) {
		t.Fatal("login boundaries", b)
	}
	card := section(b, "todo")["cards"].([]any)[0].(map[string]any)["id"]
	mark := map[string]any{"id": card, "read": true}
	owner.call("PUT", path+"/review", mark, 200)
	guest.call("PUT", path+"/review", mark, 404)
	if len(get(guest)["sections"].(map[string]any)) != 0 {
		t.Fatal("private board leaked")
	}
	input := map[string]any{"config_id": config, "config_revision": revision, "module": "timeline"}
	before := calls
	owner.call("POST", path+"/run", input, 202)
	progress := owner.call("GET", path+"?progress=1", nil, 200)
	if len(progress) != 1 || progress["run"].(map[string]any)["state"] != "queued" || guest.call("GET", path+"?progress=1", nil, 200)["run"] != nil {
		t.Fatal("unexpected progress fields or wrong owner")
	}
	owner.call("POST", path+"/run", input, 409)
	tick()
	refreshed := get(owner)
	if calls != before+1 || section(refreshed, "timeline")["count"] != float64(2) || refreshed["reviewed"].([]any)[0] != card {
		t.Fatal("partial refresh touched unrelated modules")
	}
	broken = true
	owner.call("POST", path+"/run", input, 202)
	tick()
	failed := get(owner)
	if failed["run"].(map[string]any)["state"] != "failed" || section(failed, "timeline")["updated"] != section(refreshed, "timeline")["updated"] {
		t.Fatal("failure discarded prior results")
	}
	dailyTick := func() map[string]any {
		t.Helper()
		if _, err := repo.Pool().Exec(ctx, `UPDATE activity_digests SET next_at=now()-interval '1 minute'`); err != nil {
			t.Fatal(err)
		}
		tick()
		return get(owner)
	}
	firstDaily := dailyTick()["run"].(map[string]any)
	if firstDaily["state"] != "partial" && firstDaily["state"] != "failed" {
		t.Fatal("expected the first daily window to fail")
	}
	broken, failSome = false, true
	daily := dailyTick()
	partial := daily["run"].(map[string]any)
	if partial["trigger"] != "daily" || partial["state"] != "partial" || partial["from"] != firstDaily["from"] || len(daily["reviewed"].([]any)) != 0 {
		t.Fatal("missed first daily window or did not preserve its start")
	}
	failSome = false
	card = section(daily, "todo")["cards"].([]any)[0].(map[string]any)["id"]
	owner.call("PUT", path+"/review", map[string]any{"id": card, "read": true}, 200)
	retry := map[string]any{"retry_id": partial["id"], "config_id": config, "config_revision": revision}
	before = calls
	owner.call("POST", path+"/run", retry, 202)
	owner.call("POST", path+"/run", retry, 409)
	tick()
	recovered := get(owner)
	recoveredRun := recovered["run"].(map[string]any)
	if recoveredRun["state"] != "done" || calls != before+2 || recoveredRun["from"] != partial["from"] || recoveredRun["to"] != partial["to"] || recovered["reviewed"].([]any)[0] != card {
		t.Fatal("retry duplicated successful work or changed the reporting window")
	}
	if dailyTick()["run"].(map[string]any)["from"] != partial["to"] {
		t.Fatal("daily cutoff did not advance after successful retry")
	}
	options["revision"] = 1
	options["login"] = false
	options["entry"] = true
	owner.call("PUT", path+"/settings", options, 200)
	if get(owner)["entry_due"] != true {
		t.Fatal("first entry not requested")
	}
	entry := map[string]any{"entry": true, "config_id": config, "config_revision": revision}
	owner.call("POST", path+"/run", entry, 202)
	tick()
	first := get(owner)
	owner.call("POST", path+"/run", entry, 202)
	repeated := get(owner)
	if first["entry_due"] != false || first["run"].(map[string]any)["trigger"] != "entry" || first["run"].(map[string]any)["id"] != repeated["run"].(map[string]any)["id"] || section(repeated, "timeline")["count"] != float64(1) {
		t.Fatal("entry did not stay scoped to one login")
	}
	second := &authClient{t: t, h: owner.h}
	third := &authClient{t: t, h: owner.h}
	for _, c := range []*authClient{second, third} {
		c.call("POST", "/api/v1/auth/login", map[string]any{"email": "assistant-owner@example.test", "password": "synthetic-password-123"}, 200)
	}
	second.call("POST", path+"/run", entry, 202)
	if get(second)["entry_due"] != false || get(third)["entry_due"] != true || get(owner)["run"].(map[string]any)["id"] != first["run"].(map[string]any)["id"] {
		t.Fatal("older session queued an obsolete entry brief")
	}

	if _, err := repo.Pool().Exec(ctx, `UPDATE reports SET deleted_at=now() WHERE id=$1`, report["id"]); err != nil {
		t.Fatal(err)
	}
	stale := section(get(owner), "timeline")
	if stale["stale"] != true || len(stale["cards"].([]any)) > 0 {
		t.Fatal("revealed deleted evidence", stale)
	}
}

func TestActivityDigestReviewIsOneDecision(t *testing.T) {
	owner, reviewer, repo := assistantFixture(t, "", nil)
	me := reviewer.call("GET", "/api/v1/auth/me", nil, 200)
	p := identity.Principal{Kind: "session", TeamID: me["current_team"].(string), UserID: me["user"].(map[string]any)["id"].(string)}
	task := owner.call("POST", "/api/v1/todos", map[string]any{
		"title": "Process delivery", "column_id": "backlog", "source_id": store.ID(), "operation_id": store.ID(), "assignee_id": p.UserID,
		"review": map[string]any{"criteria": "Check evidence", "reviewer_id": p.UserID},
	}, 200)
	id := task["id"].(string)
	owner.call("PATCH", "/api/v1/todos/"+id, map[string]any{"action": "submit-review", "body": "Ready", "expected_revision": task["revision"], "operation_id": store.ID()}, 200)
	svc := workspace.Service{Pool: repo.Pool()}
	signals, err := svc.ActivitySignals(t.Context(), p, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	decisions := 0
	for _, item := range signals {
		if item.TodoID == id {
			if item.Kind != "review" {
				t.Fatalf("extra signal for pending decision: %s", item.Kind)
			}
			decisions++
		}
	}
	if decisions != 1 {
		t.Fatalf("expected one review, got %d", decisions)
	}
}

func TestActivityDigestBeyondFeedLimits(t *testing.T) {
	owner, _, repo := assistantFixture(t, "", nil)
	ctx := t.Context()
	report := owner.call("POST", "/api/v1/reports", map[string]any{"title": "Older history", "body": "For the private brief", "source_id": store.ID()}, 200)
	p := identity.Principal{Kind: "session"}
	var now time.Time
	if err := repo.Pool().QueryRow(ctx, `SELECT team_id,author_id,now() FROM reports WHERE id=$1`, report["id"]).Scan(&p.TeamID, &p.UserID, &now); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Pool().Exec(ctx, `INSERT INTO notifications (id,team_id,user_id,actor_id,report_id,kind,title,created_at)
 SELECT 'sample-'||i,$1,$2,$2,$3,'own-report','Sample', $4::timestamptz-interval '35 days'+i*interval '1 second' FROM generate_series(0,240) i`, p.TeamID, p.UserID, report["id"], now); err != nil {
		t.Fatal(err)
	}
	svc := workspace.Service{Pool: repo.Pool()}
	from := now.Add(-35 * 24 * time.Hour)
	items, err := svc.ActivityBetween(ctx, p, from, from.Add(220*time.Second))
	if err != nil || len(items) != 220 || items[0].ID != "sample-220" || items[219].ID != "sample-1" || items[0].Excerpt != "" {
		t.Fatal("incorrect (from, to] or future text included", len(items), err)
	}
	recent, err := svc.RecentActivity(ctx, p, "recent")
	if err != nil || len(recent) != 1 || recent[0].Excerpt != "" {
		t.Fatal("changed regular feed", len(recent), err)
	}
}
