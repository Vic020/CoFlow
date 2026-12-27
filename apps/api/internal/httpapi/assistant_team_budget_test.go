package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
)

const aiConfigsPath = "/api/v1/assistant/configs"

func budgetConfig(c *authClient, id string) map[string]any {
	c.t.Helper()
	for _, raw := range c.call("GET", aiConfigsPath, nil, 200)["items"].([]any) {
		item := raw.(map[string]any)
		if item["id"] == id {
			return item
		}
	}
	c.t.Fatal("missing configuration")
	return nil
}
func teamBudget(c *authClient, id string) map[string]any {
	c.t.Helper()
	b := budgetConfig(c, id)["budget"].(map[string]any)
	if len(b) != 7 {
		c.t.Fatal("unexpected budget fields", b)
	}
	return b
}
func setTeamBudget(c *authClient, id string, limit, rev, want int) map[string]any {
	c.t.Helper()
	return c.call("PUT", aiConfigsPath+"/"+id+"/budget", map[string]any{"limit": limit, "expected_revision": rev}, want)
}
func budgetHandler(repo *store.Postgres, model modelTransport) http.Handler {
	return NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: &http.Client{Transport: model}})
}
func budgetRequest(c *authClient, config, rid string, sse bool) *httptest.ResponseRecorder {
	body, _ := json.Marshal(map[string]any{"request_id": rid, "config_id": config, "message": "Only a synthetic test"})
	req := httptest.NewRequest("POST", "/api/v1/assistant/chat", bytes.NewReader(body))
	req.AddCookie(c.cookie)
	req.Header.Set("Content-Type", "application/json")
	if sse {
		req.Header.Set("Accept", "text/event-stream")
	}
	res := httptest.NewRecorder()
	c.h.ServeHTTP(res, req)
	return res
}

func TestAssistantTeamBudgetSettingsAndScope(t *testing.T) {
	owner, guest, repo := assistantFixture(t, "read_workspace", nil)
	shared := configureAI(owner, "team")
	other := configureAI(owner, "team")
	personal := configureAI(owner, "personal")
	if b := teamBudget(guest, shared); b["used"] != float64(1) || b["limit"] != float64(0) || b["revision"] != float64(1) || b["exhausted"] != false {
		t.Fatal("saved connection verification should count once", b)
	}
	if budgetConfig(guest, shared)["editable"] != false || budgetConfig(owner, personal)["budget"] != nil {
		t.Fatal("mis-scoped budget")
	}
	setTeamBudget(guest, shared, 1, 1, 403)
	setTeamBudget(owner, personal, 1, 1, 404)
	setTeamBudget(owner, shared, -1, 1, 400)
	setTeamBudget(owner, shared, 1000000001, 1, 400)
	setTeamBudget(owner, shared, 3, 0, 400)
	owner.call("PUT", aiConfigsPath+"/"+shared+"/budget", map[string]any{"expected_revision": 1}, 400)
	b := setTeamBudget(owner, shared, 1, 1, 200)
	if b["revision"] != float64(2) || b["used"] != float64(1) || b["exhausted"] != true {
		t.Fatal("incorrect persisted budget", b)
	}
	setTeamBudget(owner, shared, 2, 1, 409)
	if b = teamBudget(guest, shared); b["exhausted"] != true || b["limit"] != float64(1) {
		t.Fatal("member must see current team aggregate", b)
	}
	if resp := budgetRequest(guest, shared, "blocked", false); resp.Code != 429 || !strings.Contains(resp.Body.String(), "调用次数已用尽") {
		t.Fatal(resp.Code, resp.Body.String())
	}
	// Cached verification makes no request, while a fresh test with the saved
	// key must not avoid the limit through an untrusted draft.
	owner.call("POST", aiConfigsPath+"/"+shared+"/verify", nil, 200)
	draft := map[string]any{"scope": "team", "id": shared, "expected_revision": 1, "name": "Revised", "provider": "compatible", "protocol": "chat-completions", "base_url": "https://models.example.test/v1", "model": "test-model", "budget": map[string]any{"limit": 0}}
	owner.call("POST", aiConfigsPath+"/verify", draft, 429)
	owner.call("PUT", aiConfigsPath+"/"+shared, draft, 200)
	if b = teamBudget(owner, shared); b["used"] != float64(1) || b["limit"] != float64(1) {
		t.Fatal("editing the model reset its budget", b)
	}
	proposal(owner, personal)
	if b = teamBudget(owner, shared); b["used"] != float64(1) {
		t.Fatal("personal usage consumed team budget", b)
	}
	proposal(guest, other)
	if b = teamBudget(guest, other); b["used"] != float64(3) {
		t.Fatal("tool rounds must each be counted", b)
	}
	if b = teamBudget(guest, shared); b["used"] != float64(1) {
		t.Fatal("configurations share their counters", b)
	}
	setTeamBudget(owner, shared, 0, 2, 200)
	proposal(owner, shared)
	if b = teamBudget(owner, shared); b["used"] != float64(3) || b["exhausted"] != false || b["revision"] != float64(3) {
		t.Fatal("disable must preserve counters", b)
	}
	owner.call("POST", "/api/v1/teams", map[string]any{"name": "Other synthetic team"}, 201)
	setTeamBudget(owner, shared, 100, 3, 404)
	if res := budgetRequest(owner, shared, "wrong-team", false); res.Code != 404 {
		t.Fatal(res.Code)
	}
	next := configureAI(owner, "team")
	if b = teamBudget(owner, next); b["used"] != float64(1) || b["revision"] != float64(1) {
		t.Fatal("cross-team usage leak", b)
	}
	if b = teamBudget(guest, shared); b["used"] != float64(3) || b["revision"] != float64(3) {
		t.Fatal("cross-team budget change", b)
	}
	// Simulate a previous month without requiring an injectable production clock.
	if _, err := repo.Pool().Exec(t.Context(), `UPDATE assistant_configs SET budget_month=budget_month-interval '1 month' WHERE id=$1`, shared); err != nil {
		t.Fatal(err)
	}
	b = teamBudget(guest, shared)
	reset, err := time.Parse(time.RFC3339, b["resets_at"].(string))
	if err != nil || reset.Day() != 1 || reset.Hour() != 0 || !reset.After(time.Now()) || b["used"] != float64(0) || b["unreported"] != float64(0) || b["revision"] != float64(3) {
		t.Fatal("lazy reset", b, err)
	}
	proposal(guest, shared)
	if b = teamBudget(guest, shared); b["used"] != float64(2) || b["unreported"] != float64(2) {
		t.Fatal("reset retained stale usage", b)
	}
}

func TestAssistantTeamBudgetConcurrentLastCall(t *testing.T) {
	owner, guest, repo := assistantFixture(t, "read_workspace", nil)
	id := configureAI(owner, "team")
	setTeamBudget(owner, id, 2, 1, 200)
	var calls atomic.Int32
	release := make(chan struct{})
	model := func(req *http.Request) (*http.Response, error) {
		calls.Add(1)
		select {
		case <-release:
		case <-time.After(5 * time.Second):
			return nil, io.ErrUnexpectedEOF
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"done"}}],"usage":{"prompt_tokens":8,"completion_tokens":3,"total_tokens":11}}`))}, nil
	}
	// Two independent HTTP servers share only the database.
	owner.h = budgetHandler(repo, model)
	guest.h = budgetHandler(repo, model)
	type reply struct {
		client   *authClient
		response *httptest.ResponseRecorder
	}
	responses := make(chan reply, 2)
	for _, c := range []*authClient{owner, guest} {
		go func() { responses <- reply{c, budgetRequest(c, id, "last-slot", false)} }()
	}
	var loser reply
	select {
	case loser = <-responses:
	case <-time.After(4 * time.Second):
		close(release)
		<-responses
		<-responses
		t.Fatal("budget admission blocked behind an active network request")
	}
	close(release)
	winner := <-responses
	if loser.response.Code != 429 || winner.response.Code != 200 || calls.Load() != 1 {
		t.Fatal("one request must be rejected before dispatch", loser.response.Code, winner.response.Code, calls.Load())
	}
	if res := budgetRequest(winner.client, id, "last-slot", false); res.Code != 200 || calls.Load() != 1 {
		t.Fatal("replay of a completed request charged twice", res.Code, calls.Load())
	}
	b := teamBudget(guest, id)
	if b["used"] != float64(2) || b["tokens"] != float64(11) || b["unreported"] != float64(1) || b["exhausted"] != true {
		t.Fatal("mismatched admission totals", b)
	}
	if c := budgetConfig(owner, id); c["revision"] != float64(1) || c["verified_at"] == nil {
		t.Fatal("budget invalidated verification")
	}
}

func TestAssistantTeamBudgetRetryAndStream(t *testing.T) {
	owner, _, repo := assistantFixture(t, "read_workspace", nil)
	id := configureAI(owner, "team")
	setTeamBudget(owner, id, 2, 1, 200)
	var calls atomic.Int32
	owner.h = budgetHandler(repo, func(req *http.Request) (*http.Response, error) {
		if calls.Add(1) == 1 {
			return &http.Response{StatusCode: 503, Body: io.NopCloser(strings.NewReader("{}"))}, nil
		}
		sse := "data: " + `{"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}` + "\n\ndata: " + `{"usage":{"input_tokens":5,"output_tokens":3},"choices":[]}` + "\n\ndata: [DONE]\n\n"
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(sse))}, nil
	})
	if res := budgetRequest(owner, id, "retry", false); res.Code != 429 || calls.Load() != 1 {
		t.Fatal("retry bypassed last slot", res.Code, calls.Load())
	}
	if b := teamBudget(owner, id); b["used"] != float64(2) || b["unreported"] != float64(2) || b["tokens"] != float64(0) {
		t.Fatal("unconfirmed usage was misrepresented", b)
	}
	setTeamBudget(owner, id, 3, 2, 200)
	if res := budgetRequest(owner, id, "retry", true); res.Code != 200 || !strings.Contains(res.Body.String(), "event: done") || calls.Load() != 2 {
		t.Fatal("stream after increase", res.Code, res.Body.String(), calls.Load())
	}
	if b := teamBudget(owner, id); b["used"] != float64(3) || b["unreported"] != float64(2) || b["tokens"] != float64(8) || b["exhausted"] != true {
		t.Fatal("stream total", b)
	}
}

func TestAssistantTeamBudgetWorkersAndResume(t *testing.T) {
	owner, _, repo := assistantFixture(t, "read_workspace", nil)
	config := configureAI(owner, "team")
	setTeamBudget(owner, config, 1, 1, 200)
	ctx := t.Context()
	var calls int
	svc := taskService(repo, func(r *http.Request) (*http.Response, error) {
		calls++
		return modelReply(map[string]any{"role": "assistant", "content": "Synthetic reply"}), nil
	})

	// Blocked work reports a stable error and can resume on the original model.
	id := store.ID()
	const runs = "/api/v1/assistant/runs"
	body := map[string]any{"id": id, "chat": map[string]any{"request_id": id, "config_id": config, "message": "Summarize work"}}
	created := owner.call("POST", runs, body, 202)
	svc.RunNextTask(ctx)
	state := owner.call("GET", runs+"/"+id, nil, 200)
	doc := owner.call("GET", "/api/v1/assistant/conversations/"+created["conversation_id"].(string), nil, 200)
	if state["status"] != "failed" || !strings.Contains(state["error"].(string), "调用次数已用尽") || doc["last_failure"].(map[string]any)["code"] != "team_budget" || doc["config_snapshot"].(map[string]any)["budget"] != nil {
		t.Fatal("missing budget failure or stale budget in saved history")
	}

	const digest = "/api/v1/assistant/activity-digest"
	owner.call("POST", "/api/v1/reports", map[string]any{"title": "Sample", "body": "Synthetic brief", "source_id": store.ID()}, 200)
	owner.call("POST", digest+"/run", map[string]any{"module": "timeline", "config_id": config, "config_revision": 1}, 202)
	if err := svc.DigestTick(ctx); err != nil {
		t.Fatal(err)
	}
	run := owner.call("GET", digest+"?progress=1", nil, 200)["run"].(map[string]any)
	if run["state"] != "failed" || run["error"] != "team_budget" {
		t.Fatal("digest did not surface budget exhaustion", run)
	}
	if b := run["batches"].([]any)[0].(map[string]any); b["attempts"] != nil {
		t.Fatal("blocked digest reported a provider call", b)
	}

	const jobs = "/api/v1/assistant/jobs"
	job := owner.call("POST", jobs, map[string]any{"title": "Weekly summary", "config_id": config, "template": map[string]any{"id": "builtin-brief", "version": 1}, "prompt": "Report progress", "locale": "en", "timezone": "UTC", "local_time": "09:00", "weekdays": []int{1}, "enabled": true}, 200)
	if _, err := repo.Pool().Exec(ctx, `UPDATE assistant_jobs SET next_run_at=now()-interval '1 minute' WHERE id=$1`, job["id"]); err != nil {
		t.Fatal(err)
	}
	svc.Tick(ctx)
	scheduled := owner.call("GET", jobs+"/"+job["id"].(string)+"/runs", nil, 200)["items"].([]any)[0].(map[string]any)
	if scheduled["state"] != "failed" || !strings.Contains(scheduled["message"].(string), "调用次数已用尽") || calls != 0 {
		t.Fatal("exhausted scheduled request was retried or sent upstream", scheduled, calls)
	}
	setTeamBudget(owner, config, 2, 2, 200)
	owner.call("POST", runs+"/"+id+"/resume", nil, 200)
	svc.RunNextTask(ctx)
	if state = owner.call("GET", runs+"/"+id, nil, 200); state["status"] != "completed" || calls != 1 {
		t.Fatal("resume after limit change", state, calls)
	}
}
