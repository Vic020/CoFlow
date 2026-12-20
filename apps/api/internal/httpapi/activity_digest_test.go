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

func TestActivityDigestBatchResumeAndStop(t *testing.T) {
	owner, guest, repo := assistantFixture(t, "", nil)
	ctx := t.Context()
	const path = "/api/v1/assistant/activity-digest"
	config := configureAI(owner, "personal")
	revision := owner.call("GET", "/api/v1/assistant/configs", nil, 200)["items"].([]any)[0].(map[string]any)["revision"]
	input := map[string]any{"config_id": config, "config_revision": revision, "module": "timeline"}
	report := owner.call("POST", "/api/v1/reports", map[string]any{"title": "Synthetic evidence", "body": "Private sample", "source_id": store.ID()}, 200)
	if _, err := repo.Pool().Exec(ctx, `INSERT INTO notifications(id,team_id,user_id,actor_id,report_id,kind,title,created_at)
 SELECT 'event-'||i, team_id, author_id, author_id, id, 'own-report','Synthetic evidence',now()-i*interval '1 second'
 FROM reports CROSS JOIN generate_series(1,48) i WHERE id=$1`, report["id"]); err != nil {
		t.Fatal(err)
	}
	progress := func() map[string]any { return owner.call("GET", path+"?progress=1", nil, 200)["run"].(map[string]any) }
	board := func() map[string]any { return owner.call("GET", path, nil, 200) }
	section := func(b map[string]any) map[string]any {
		return b["sections"].(map[string]any)["timeline"].(map[string]any)
	}
	calls := 0
	var first any
	client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		content, finish := `{"title":"Checkpoint","summary":"Verified sample","primary":"1"}`, "stop"
		switch calls {
		case 2, 3:
			if calls == 2 {
				run := progress()
				data, _ := json.Marshal(run)
				if run["saved"] != float64(1) || len(run["batches"].([]any)) != 3 || strings.Contains(string(data), "Synthetic evidence") || strings.Contains(string(data), "Checkpoint") {
					t.Fatal("bad live progress", run)
				}
				part := section(board())
				if part["partial"] != true {
					t.Fatal("missing checkpoint")
				}
				first = part["cards"].([]any)[0].(map[string]any)["id"]
				owner.call("PUT", path+"/review", map[string]any{"id": first, "read": true}, 200)
			}
			content, finish = `{"title":"never persist this fragment`, "length"
		case 6:
			stop := map[string]any{"id": progress()["id"]}
			guest.call("POST", path+"/stop", stop, 409)
			owner.call("POST", path+"/stop", stop, 200)
			content = `{"title":"Late result","summary":"Ignore"}`
		}
		result, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": content}, "finish_reason": finish}}, "usage": map[string]any{"total_tokens": 10}})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(result)))}, nil
	})}
	s := assistant.Service{Identity: identity.New(repo.Pool()), Workspace: &workspace.Service{Pool: repo.Pool()}, Pool: repo.Pool(), Key: base64.StdEncoding.EncodeToString(make([]byte, 32)), Client: client}
	owner.call("POST", path+"/run", input, 202)
	if err := s.DigestTick(ctx); err != nil {
		t.Fatal(err)
	}
	run := progress()
	if calls != 4 || run["state"] != "partial" || run["saved"] != float64(2) || run["batches"].([]any)[1].(map[string]any)["error"] != "output_length" {
		t.Fatal("invalid failure isolation", calls, run)
	}
	data, _ := json.Marshal(board())
	for _, private := range []string{"never persist", "batch_key", "generation"} {
		if strings.Contains(string(data), private) {
			t.Fatal("unsafe progress", private)
		}
	}
	retry := map[string]any{"config_id": config, "config_revision": revision, "retry_id": run["id"]}
	owner.call("POST", path+"/run", retry, 202)
	owner.call("POST", path+"/run", retry, 409)
	if err := s.DigestTick(ctx); err != nil {
		t.Fatal(err)
	}
	complete := board()
	after := progress()
	if calls != 5 || after["state"] != "done" || after["to"] != run["to"] || after["from"] != run["from"] || after["tokens"] != float64(50) || after["batches"].([]any)[2].(map[string]any)["state"] != "reused" || section(complete)["count"] != float64(49) || section(complete)["partial"] == true || complete["reviewed"].([]any)[0] != first {
		t.Fatal("unexpected reprocessing", calls, after)
	}
	owner.call("POST", path+"/run", input, 202)
	if err := s.DigestTick(ctx); err != nil {
		t.Fatal(err)
	}
	if calls != 6 || progress()["state"] != "stopped" || section(board())["updated"] != section(complete)["updated"] {
		t.Fatal("stop did not fence late output", calls, progress())
	}
}

func TestActivityDigestPersonalPolicyAndRevocation(t *testing.T) {
	owner, _, repo := assistantFixture(t, "", nil)
	ctx := t.Context()
	const path = "/api/v1/assistant/activity-digest"
	config := configureAI(owner, "personal")
	revision := owner.call("GET", "/api/v1/assistant/configs", nil, 200)["items"].([]any)[0].(map[string]any)["revision"]
	owner.call("POST", "/api/v1/reports", map[string]any{"title": "Draft plan", "body": "Ready for review", "source_id": store.ID()}, 200)
	settings := owner.call("PATCH", "/api/v1/assistant/behavior", map[string]any{"model_retries": 2, "task_tokens": 10, "output_tokens": 1234}, 200)
	initial := map[string]any{"module": "timeline", "config_id": config, "config_revision": revision}
	progress := func() map[string]any { return owner.call("GET", path+"?progress=1", nil, 200)["run"].(map[string]any) }
	calls := 0
	client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		var data map[string]any
		if err := json.NewDecoder(r.Body).Decode(&data); err != nil || data["max_tokens"] != float64(1234) || data["tools"] != nil {
			t.Fatal("invalid model options")
		}
		content := "missing summary"
		if calls == 2 {
			if _, err := repo.Pool().Exec(ctx, `UPDATE assistant_configs SET revision=revision+1 WHERE id=$1`, config); err != nil {
				t.Fatal(err)
			}
			content = `{"title":"Late result","summary":"No longer authorized"}`
		}
		raw, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": content}}}, "usage": map[string]any{"total_tokens": 10}})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(raw)))}, nil
	})}
	s := assistant.Service{Identity: identity.New(repo.Pool()), Workspace: &workspace.Service{Pool: repo.Pool()}, Pool: repo.Pool(), Key: base64.StdEncoding.EncodeToString(make([]byte, 32)), Client: client}
	owner.call("POST", path+"/run", initial, 202)
	if err := s.DigestTick(ctx); err != nil {
		t.Fatal(err)
	}
	run := progress()
	if calls != 1 || run["error"] != "task_tokens" || run["state"] != "failed" || run["tokens"] != float64(10) {
		t.Fatal("repair ignored budget", calls, run)
	}
	retry := map[string]any{"config_id": config, "config_revision": revision, "retry_id": run["id"]}
	owner.call("POST", path+"/run", retry, 202)
	if err := s.DigestTick(ctx); err != nil {
		t.Fatal(err)
	}
	if calls != 1 || progress()["error"] != "task_tokens" {
		t.Fatal("resume reset task budget")
	}
	settings["task_tokens"] = 0
	owner.call("PATCH", "/api/v1/assistant/behavior", settings, 200)
	retry["retry_id"] = progress()["id"]
	owner.call("POST", path+"/run", retry, 202)
	if err := s.DigestTick(ctx); err == nil {
		t.Fatal("expected revoked permission")
	}
	b := owner.call("GET", path, nil, 200)
	if calls != 2 || progress()["error"] != "config_changed" || len(b["sections"].(map[string]any)) != 0 {
		t.Fatal("late result after revocation", calls, progress())
	}
}

func TestActivityDigestCardChat(t *testing.T) {
	owner, guest, repo := assistantFixture(t, "", nil)
	ctx := t.Context()
	config := configureAI(owner, "team")
	me := owner.call("GET", "/api/v1/auth/me", nil, 200)
	p := identity.Principal{Kind: "session", TeamID: me["current_team"].(string), UserID: me["user"].(map[string]any)["id"].(string)}
	for _, name := range []string{"Launch design", "Launch schedule"} {
		owner.call("POST", "/api/v1/reports", map[string]any{"title": name, "body": "Do not copy this excerpt", "source_id": store.ID()}, 200)
	}
	// Use the same clock as notifications.created_at. The local PostgreSQL VM
	// can be ahead of the test process even after both requests have returned.
	var to time.Time
	if err := repo.Pool().QueryRow(ctx, "SELECT clock_timestamp()").Scan(&to); err != nil {
		t.Fatal(err)
	}
	from := to.Add(-time.Hour)
	work := workspace.Service{Pool: repo.Pool()}
	events, err := work.ActivityBetween(ctx, p, from, to)
	if err != nil || len(events) != 2 {
		t.Fatal("expected two report events", err, len(events))
	}
	card := assistant.DigestCard{ID: store.ID(), Title: "Launch review", Summary: "Progress so far", Next: "Check tasks", SourceIDs: []string{events[0].ID, events[1].ID}}
	section := assistant.DigestSection{From: from, To: to, Updated: to, Count: 2, Cards: []assistant.DigestCard{card, {ID: store.ID(), Title: "Unrelated summary", SourceIDs: []string{events[0].ID}}}}
	write := func() {
		t.Helper()
		if _, err := repo.Pool().Exec(ctx, `INSERT INTO activity_digests(team_id,owner_id,sections) VALUES($1,$2,$3) ON CONFLICT(team_id,owner_id) DO UPDATE SET sections=excluded.sections`, p.TeamID, p.UserID, map[string]assistant.DigestSection{"timeline": section}); err != nil {
			t.Fatal(err)
		}
	}
	write()
	calls := 0
	selected := events[1].ID
	client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		var body struct {
			Messages []struct {
				Content string `json:"content"`
			} `json:"messages"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		msg := body.Messages[len(body.Messages)-1].Content
		for _, want := range []string{card.Title, card.Summary, card.Next, events[0].ReportID, events[1].ReportID, `"selected_source_id":"` + selected + `"`, "Check evidence"} {
			if !strings.Contains(msg, want) {
				t.Fatalf("missing card reference %s", want)
			}
		}
		if strings.Contains(msg, "Unrelated summary") || strings.Contains(msg, "Do not copy this excerpt") {
			t.Fatal("sent unrelated or raw data")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"role":"assistant","content":"Reviewed"}}]}`))}, nil
	})}
	owner.h = NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: client})
	guest.h = owner.h
	const chat = "/api/v1/assistant/chat"
	ref := map[string]any{"digest_card": card.ID, "digest_source": selected}
	input := map[string]any{"config_id": config, "request_id": store.ID(), "message": "Check evidence", "context": ref}
	guest.call("POST", chat, input, 400)
	result := owner.call("POST", chat, input, 200)
	input["conversation_id"] = result["conversation_id"]
	if result["turn"].(map[string]any)["user"] != "Check evidence" {
		t.Fatal("personal evidence leaked into message history")
	}
	selected = events[0].ID
	ref["digest_source"] = selected
	owner.call("POST", chat, input, 409)
	input["request_id"] = store.ID()
	owner.call("POST", chat, input, 200)
	input["request_id"] = store.ID()
	ref["digest_source"] = "foreign"
	owner.call("POST", chat, input, 400)
	ref["digest_source"] = selected
	section.Cards[0].SourceIDs = append(card.SourceIDs, "missing")
	write()
	input["request_id"] = store.ID()
	owner.call("POST", chat, input, 400)
	b := owner.call("GET", "/api/v1/assistant/activity-digest", nil, 200)
	if calls != 2 || len(b["reviewed"].([]any)) != 0 {
		t.Fatal("unexpected billing or review mutation", calls)
	}
}
