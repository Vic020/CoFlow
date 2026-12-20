package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"coflow/api/internal/assistant"
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
)

func chatRuntimeFixture(t *testing.T, model modelTransport) (*authClient, string, *store.Postgres) {
	t.Helper()
	owner, _, repo := assistantFixture(t, "read_workspace", nil)
	config := configureAI(owner, "personal")
	owner.h = NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), BootstrapToken: testBootstrapToken, AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: &http.Client{Transport: model}})
	return owner, config, repo
}

func modelReply(msg map[string]any) *http.Response {
	body, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": msg}}})
	return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(bytes.NewReader(body))}
}

func TestAssistantChatEndsWithToolFreeSummary(t *testing.T) {
	calls := 0
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		calls++
		deadline, ok := r.Context().Deadline()
		if !ok || time.Until(deadline) < 30*time.Second || time.Until(deadline) > assistantTurnTimeout {
			t.Fatal("unexpected request deadline")
		}
		var payload map[string]any
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			t.Fatal(err)
		}
		if calls == 4 {
			if payload["tools"] != nil {
				t.Fatal("summary may not call tools")
			}
			return modelReply(map[string]any{"role": "assistant", "content": "Verified summary."}), nil
		}
		if calls > 4 || payload["tools"] == nil {
			t.Fatal("wrong tool budget")
		}
		call := map[string]any{"id": fmt.Sprintf("read-%d", calls), "type": "function", "function": map[string]any{"name": "read_workspace", "arguments": "{}"}}
		return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{call}}), nil
	})
	raw, _ := json.Marshal(map[string]any{"config_id": config, "request_id": store.ID(), "message": "Summarize only verified data"})
	for i := 0; i < 2; i++ {
		req := httptest.NewRequest("POST", "/api/v1/assistant/chat", bytes.NewReader(raw))
		req.AddCookie(owner.cookie)
		req.Header.Set("Accept", "text/event-stream")
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		owner.h.ServeHTTP(w, req)
		text := w.Body.String()
		if calls != 4 || !strings.Contains(text, "event: done") || !strings.Contains(text, "Verified summary.") || strings.Contains(text, "event: error") {
			t.Fatal("turn did not commit once", calls)
		}
		if i == 0 && (!strings.Contains(text, `"phase":"summary"`) || !strings.Contains(text, `"phase":"tools"`)) {
			t.Fatal("missing live progress")
		}
	}
}

func TestAssistantExtractionDoesNotRejectOrdinaryChat(t *testing.T) {
	owner, config, repo := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		return modelReply(map[string]any{"role": "assistant", "content": "Ready"}), nil
	})
	ctx := context.Background()
	team := owner.call("GET", "/api/v1/auth/me", nil, 200)["current_team"].(string)
	var member string
	if err := repo.Pool().QueryRow(ctx, `SELECT owner_id FROM assistant_configs WHERE id=$1`, config).Scan(&member); err != nil {
		t.Fatal(err)
	}
	tx, err := repo.Pool().Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, "ai-extract:"+team+":"+member); err != nil {
		t.Fatal(err)
	}
	owner.call("POST", "/api/v1/assistant/chat", map[string]any{"config_id": config, "message": "Read only", "request_id": store.ID()}, 200)
	owner.call("POST", "/api/v1/assistant/context-auto", map[string]any{"config_id": config, "mode": "organize", "request_id": store.ID()}, 409)
}

// Scale the regular server timeout down so the test crosses it without
// making the suite wait for a real slow model.
func TestAssistantTurnExtendsOnlyItsOwnWriteDeadline(t *testing.T) {
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		select {
		case <-r.Context().Done():
			return nil, r.Context().Err()
		case <-time.After(400 * time.Millisecond):
		}
		return modelReply(map[string]any{"role": "assistant", "content": "Slow but complete"}), nil
	})
	srv := httptest.NewUnstartedServer(owner.h)
	srv.Config.WriteTimeout = 200 * time.Millisecond
	srv.Start()
	defer srv.Close()
	for _, stream := range []bool{false, true} {
		raw, _ := json.Marshal(map[string]any{"config_id": config, "request_id": store.ID(), "message": "Slow synthetic turn"})
		req, err := http.NewRequestWithContext(t.Context(), "POST", srv.URL+"/api/v1/assistant/chat", bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		req.AddCookie(owner.cookie)
		req.Header.Set("Content-Type", "application/json")
		if stream {
			req.Header.Set("Accept", "text/event-stream")
		}
		res, err := srv.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		body, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != 200 || !bytes.Contains(body, []byte("Slow but complete")) || stream && !bytes.Contains(body, []byte("event: done")) {
			t.Fatalf("response cut off stream=%t status=%d err=%v", stream, res.StatusCode, err)
		}
	}
	if srv.Config.WriteTimeout != 200*time.Millisecond {
		t.Fatal("other routes lost the server timeout")
	}
}

func truncatedReply() *http.Response {
	return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"choices":[{"finish_reason":"length","message":{"content":"discard-me","tool_calls":[{"function":{"name":"propose_todo","arguments":"{"}}]}}]}`))}
}

func TestAssistantChatCompactsOnlyTheInterruptedGeneration(t *testing.T) {
	n := 0
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		n++
		raw, _ := io.ReadAll(r.Body)
		body := string(raw)
		if strings.Contains(body, `"max_tokens":`) || strings.Contains(body, "discard-me") {
			t.Fatal("wrong output budget or incomplete bytes reused")
		}
		switch n {
		case 1:
			return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{map[string]any{"id": "one", "type": "function", "function": map[string]any{"name": "read_workspace", "arguments": "{}"}}}}), nil
		case 2:
			return truncatedReply(), nil
		case 3:
			if !strings.Contains(body, "truncated and discarded") || !strings.Contains(body, `"tool_call_id":"one"`) {
				t.Fatal("lost prior results")
			}
		default:
			t.Fatal("unexpected extra generation")
		}
		return modelReply(map[string]any{"role": "assistant", "content": "OK"}), nil
	})
	in := map[string]any{"config_id": config, "request_id": store.ID(), "message": "Check work"}
	turn := owner.call("POST", "/api/v1/assistant/chat", in, 200)["turn"].(map[string]any)
	events, _ := json.Marshal(turn["run"])
	if n != 3 || turn["model_retries"] != float64(1) || !strings.Contains(string(events), `"tool":"read_workspace"`) || !strings.Contains(string(events), `"phase":"compact"`) || len(turn["actions"].([]any)) != 0 {
		t.Fatal("incorrect trace", string(events))
	}
}

func TestAssistantChatFailedFollowup(t *testing.T) {
	calls := 0
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		calls++
		if calls <= 2 {
			return truncatedReply(), nil
		}
		raw, _ := io.ReadAll(r.Body)
		if !bytes.Contains(raw, []byte("Synthetic original question")) || !bytes.Contains(raw, []byte("output_length")) || bytes.Contains(raw, []byte("discard-me")) {
			t.Fatal("missing or invalid failure context")
		}
		return modelReply(map[string]any{"role": "assistant", "content": "Output truncated"}), nil
	})
	in := map[string]any{"config_id": config, "request_id": store.ID(), "message": "Synthetic original question"}
	id := owner.call("POST", "/api/v1/assistant/conversations", in, 200)["id"].(string)
	in["conversation_id"] = id
	owner.call("POST", "/api/v1/assistant/chat", in, 400)
	persisted := owner.call("GET", "/api/v1/assistant/conversations/"+id, nil, 200)
	if calls != 2 || persisted["last_failure"].(map[string]any)["code"] != "output_length" || persisted["turns"] != nil {
		t.Fatal("failure retention")
	}
	in["request_id"] = store.ID()
	in["message"] = "Why the limit?"
	turn := owner.call("POST", "/api/v1/assistant/chat", in, 200)["turn"].(map[string]any)
	if turn["previous"] == nil || turn["approval_eligible"] == true || calls != 3 {
		t.Fatal("invalid follow-up")
	}
	persisted = owner.call("GET", "/api/v1/assistant/conversations/"+id, nil, 200)
	if persisted["last_failure"] != nil || persisted["unanswered"] != nil {
		t.Fatal("stale failure")
	}
}

func TestAssistantExtractionLengthIsolated(t *testing.T) {
	calls := 0
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) { calls++; return truncatedReply(), nil })
	owner.call("PATCH", "/api/v1/assistant/behavior", map[string]any{"model_retries": 0, "revision": 0}, 200)
	out := owner.call("POST", "/api/v1/assistant/context-auto", map[string]any{"config_id": config, "mode": "organize", "request_id": store.ID()}, 200)
	if calls != 1 || len(out["errors"].([]any)) != 1 || len(out["items"].([]any)) != 0 {
		t.Fatal("did not honor zero retries or invalid error response")
	}
}

func TestAssistantChatExtendsForNewSourcesOnly(t *testing.T) {
	n := 0
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		n++
		raw, _ := io.ReadAll(r.Body)
		if n == 6 {
			if bytes.Contains(raw, []byte(`"tools":`)) {
				t.Fatal("repeated query extended the tool loop")
			}
			return modelReply(map[string]any{"role": "assistant", "content": "Summary"}), nil
		}
		if n > 6 || !bytes.Contains(raw, []byte(`"tools":`)) {
			t.Fatal("missing source followup", n)
		}
		tool := "read_workspace"
		if n >= 3 {
			tool = "find_todos"
		}
		call := map[string]any{"id": fmt.Sprintf("query-%d", n), "type": "function", "function": map[string]any{"name": tool, "arguments": "{}"}}
		return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{call}}), nil
	})
	owner.call("POST", "/api/v1/todos", map[string]any{"title": "Test scope", "column_id": "backlog", "operation_id": store.ID(), "source_id": store.ID()}, 200)
	owner.call("POST", "/api/v1/assistant/chat", map[string]any{"config_id": config, "request_id": store.ID(), "message": "Review"}, 200)
	if n != 6 {
		t.Fatal("unexpected number of requests", n)
	}
}

func taskService(repo *store.Postgres, model modelTransport) *assistant.Service {
	return &assistant.Service{Pool: repo.Pool(), Identity: identity.New(repo.Pool()), Workspace: &workspace.Service{Pool: repo.Pool()}, Repo: repo, Key: base64.StdEncoding.EncodeToString(make([]byte, 32)), Client: &http.Client{Transport: model}}
}

func TestAssistantTaskProductiveReadsAndReplay(t *testing.T) {
	var ids []string
	n := 0
	model := func(r *http.Request) (*http.Response, error) {
		n++
		if n > len(ids) {
			return modelReply(map[string]any{"role": "assistant", "content": "All tasks read."}), nil
		}
		call := map[string]any{"id": fmt.Sprint(n), "type": "function", "function": map[string]any{"name": "read_todo", "arguments": fmt.Sprintf(`{"todo_id":%q}`, ids[n-1])}}
		return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{call}}), nil
	}
	owner, config, repo := chatRuntimeFixture(t, model)
	svc := taskService(repo, model)
	for i := range 14 {
		todo := owner.call("POST", "/api/v1/todos", map[string]any{"title": fmt.Sprintf("Task %d", i), "column_id": "backlog", "operation_id": store.ID(), "source_id": store.ID()}, 200)
		ids = append(ids, todo["id"].(string))
	}
	id := store.ID()
	body := map[string]any{"id": id, "chat": map[string]any{"request_id": id, "config_id": config, "message": "Read the tasks"}}
	const base = "/api/v1/assistant/runs"
	owner.call("POST", base, body, 202)
	owner.call("POST", base+"/"+id+"/stop", nil, 200)
	if svc.RunNextTask(t.Context()) {
		t.Fatal("stopped job claimed")
	}
	owner.call("POST", base+"/"+id+"/resume", nil, 200)
	if !svc.RunNextTask(t.Context()) {
		t.Fatal("no work claimed")
	}
	v := owner.call("GET", base+"/"+id, nil, 200)
	if n != 15 || v["status"] != "completed" || v["events"] == nil {
		t.Fatalf("calls %d, result %#v", n, v)
	}
	owner.call("POST", base, body, 202)
	if svc.RunNextTask(t.Context()) {
		t.Fatal("replayed committed work")
	}
}

func TestAssistantTaskContinuation(t *testing.T) {
	n := 0
	model := func(r *http.Request) (*http.Response, error) {
		n++
		raw, _ := io.ReadAll(r.Body)
		if !bytes.Contains(raw, []byte(`"max_tokens":1234`)) {
			t.Fatal("missing custom cap")
		}
		if n == 1 {
			return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"choices":[{"finish_reason":"length","message":{"role":"assistant","content":"Once upon a time"}}],"usage":{"total_tokens":100}}`))}, nil
		}
		if bytes.Contains(raw, []byte(`"tools":`)) {
			t.Fatal("continuation has tools")
		}
		return modelReply(map[string]any{"role": "assistant", "content": "upon a time in a forest."}), nil
	}
	owner, config, repo := chatRuntimeFixture(t, model)
	svc := taskService(repo, model)
	owner.call("PATCH", "/api/v1/assistant/behavior", map[string]any{"output_tokens": 1234, "task_tokens": 0, "model_retries": 2}, 200)
	id := store.ID()
	v := owner.call("POST", "/api/v1/assistant/runs", map[string]any{"id": id, "chat": map[string]any{"request_id": id, "config_id": config, "message": "Tell a story"}}, 202)
	svc.RunNextTask(t.Context())
	state := owner.call("GET", "/api/v1/assistant/runs/"+id, nil, 200)
	doc := owner.call("GET", "/api/v1/assistant/conversations/"+v["conversation_id"].(string), nil, 200)
	b, _ := json.Marshal(doc)
	if n != 2 || !bytes.Contains(b, []byte("Once upon a time in a forest.")) || state["tokens"] != float64(100) {
		t.Fatal(n, state, string(b))
	}
}

func TestAssistantTaskCheckpointAfterBudget(t *testing.T) {
	n := 0
	model := func(r *http.Request) (*http.Response, error) {
		n++
		if n == 1 {
			return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"role":"assistant","tool_calls":[{"id":"read","type":"function","function":{"name":"read_workspace","arguments":"{}"}}]}}],"usage":{"total_tokens":40}}`))}, nil
		}
		raw, _ := io.ReadAll(r.Body)
		if !bytes.Contains(raw, []byte(`"tool_call_id":"read"`)) {
			t.Fatal("resumed without the prior verified read")
		}
		return modelReply(map[string]any{"role": "assistant", "content": "Ready"}), nil
	}
	owner, config, repo := chatRuntimeFixture(t, model)
	svc := taskService(repo, model)
	behavior := owner.call("PATCH", "/api/v1/assistant/behavior", map[string]any{"task_tokens": 40}, 200)
	id := store.ID()
	path := "/api/v1/assistant/runs/" + id
	owner.call("POST", "/api/v1/assistant/runs", map[string]any{"id": id, "chat": map[string]any{"request_id": id, "config_id": config, "message": "Check workspace"}}, 202)
	svc.RunNextTask(t.Context())
	v := owner.call("GET", path+"?pending=1", nil, 200)
	if n != 1 || v["status"] != "failed" || v["pending"] == nil || v["tokens"] != float64(40) {
		t.Fatal(v)
	}
	behavior["task_tokens"] = 0
	owner.call("PATCH", "/api/v1/assistant/behavior", behavior, 200)
	owner.call("POST", path+"/resume", nil, 200)
	svc.RunNextTask(t.Context())
	v = owner.call("GET", path, nil, 200)
	if n != 2 || v["status"] != "completed" || v["pending"] != nil {
		t.Fatal(v)
	}
}

func TestAssistantTaskBatchResume(t *testing.T) {
	n := 0
	model := func(r *http.Request) (*http.Response, error) {
		n++
		if n == 2 {
			return truncatedReply(), nil
		}
		if n%2 == 1 {
			call := map[string]any{"id": fmt.Sprint(n), "type": "function", "function": map[string]any{"name": "read_workspace", "arguments": "{}"}}
			return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{call}}), nil
		}
		return modelReply(map[string]any{"role": "assistant", "content": "No change"}), nil
	}
	owner, config, repo := chatRuntimeFixture(t, model)
	svc := taskService(repo, model)
	owner.call("PATCH", "/api/v1/assistant/behavior", map[string]any{"model_retries": 0}, 200)
	sources := []map[string]any{}
	for i := range 2 {
		entry := owner.call("POST", "/api/v1/todos", map[string]any{"title": fmt.Sprintf("Fixture %d", i), "column_id": "backlog", "source_id": store.ID(), "operation_id": store.ID()}, 200)
		sources = append(sources, map[string]any{"config_id": config, "mode": "extract", "source_kind": "todo", "source_id": entry["id"]})
	}
	id := store.ID()
	path := "/api/v1/assistant/runs/" + id
	owner.call("POST", "/api/v1/assistant/runs", map[string]any{"id": id, "sources": sources}, 202)
	svc.RunNextTask(t.Context())
	v := owner.call("GET", path, nil, 200)
	if n != 4 || v["status"] != "failed" || v["steps"].([]any)[1].(map[string]any)["state"] != "completed" {
		t.Fatal(n, v)
	}
	owner.call("POST", path+"/resume", nil, 200)
	svc.RunNextTask(t.Context())
	v = owner.call("GET", path, nil, 200)
	if n != 6 || v["status"] != "completed" {
		t.Fatal(n, v)
	}
}

func TestAssistantTaskLateReply(t *testing.T) {
	for _, action := range []string{"stop", "revoke"} {
		t.Run(action, func(t *testing.T) {
			started, release := make(chan struct{}), make(chan struct{})
			model := func(r *http.Request) (*http.Response, error) {
				close(started)
				<-release
				return modelReply(map[string]any{"role": "assistant", "content": "late reply"}), nil
			}
			owner, config, repo := chatRuntimeFixture(t, model)
			svc := taskService(repo, model)
			id := store.ID()
			run := owner.call("POST", "/api/v1/assistant/runs", map[string]any{"id": id, "chat": map[string]any{"request_id": id, "config_id": config, "message": "Check"}}, 202)
			done := make(chan bool, 1)
			go func() { done <- svc.RunNextTask(t.Context()) }()
			select {
			case <-started:
			case <-done:
				t.Fatal("worker did not start")
			case <-time.After(6 * time.Second):
				t.Fatal("timed out before generation")
			}
			if action == "stop" {
				owner.call("POST", "/api/v1/assistant/runs/"+id+"/stop", nil, 200)
			} else {
				if _, err := repo.Pool().Exec(t.Context(), "UPDATE assistant_configs SET verified_at=NULL WHERE id=$1", config); err != nil {
					t.Fatal(err)
				}
			}
			close(release)
			<-done
			state := owner.call("GET", "/api/v1/assistant/runs/"+id, nil, 200)
			doc := owner.call("GET", "/api/v1/assistant/conversations/"+run["conversation_id"].(string), nil, 200)
			if state["status"] == "completed" || doc["turns"] != nil {
				t.Fatal("late response committed", state, doc)
			}
		})
	}
}

func TestAssistantTaskRetainsOldHistory(t *testing.T) {
	n := 0
	model := func(r *http.Request) (*http.Response, error) {
		n++
		raw, _ := io.ReadAll(r.Body)
		if n == 22 && (!bytes.Contains(raw, []byte("Question 21")) || !bytes.Contains(raw, []byte("Condensed earlier turns"))) {
			t.Fatal("lost conversation context")
		}
		return modelReply(map[string]any{"role": "assistant", "content": strings.Repeat("Answer ", 300)}), nil
	}
	owner, config, repo := chatRuntimeFixture(t, model)
	svc := taskService(repo, model)
	id := store.ID()
	v := owner.call("POST", "/api/v1/assistant/runs", map[string]any{"id": id, "chat": map[string]any{"request_id": id, "config_id": config, "message": "Question 1"}}, 202)
	svc.RunNextTask(t.Context())
	conversation := v["conversation_id"].(string)
	var p identity.Principal
	p.Kind = "session"
	if err := repo.Pool().QueryRow(t.Context(), "SELECT c.team_id,c.owner_id,m.role FROM assistant_conversations c JOIN memberships m ON m.team_id=c.team_id AND m.user_id=c.owner_id WHERE c.id=$1", conversation).Scan(&p.TeamID, &p.UserID, &p.Role); err != nil {
		t.Fatal(err)
	}
	for i := 2; i <= 22; i++ {
		_, err := svc.Chat(t.Context(), p, assistant.ChatInput{ConversationID: conversation, ConfigID: config, RequestID: store.ID(), Message: fmt.Sprintf("Question %d", i)})
		if err != nil {
			t.Fatal(err)
		}
	}
	doc, err := svc.Conversation(t.Context(), p, conversation)
	if err != nil || len(doc.Turns) != 22 || doc.Turns[0].User != "Question 1" {
		t.Fatal("history truncated", err)
	}
}

func TestAssistantBackgroundDiagnosisIsolatesSelectedTurn(t *testing.T) {
	type obj = map[string]any
	model := func(r *http.Request) (*http.Response, error) {
		return modelReply(obj{"role": "assistant", "content": "original answer"}), nil
	}
	owner, cfg, repo := chatRuntimeFixture(t, model)
	const path = "/api/v1/assistant/"
	first := owner.call("POST", path+"chat", obj{"config_id": cfg, "request_id": store.ID(), "message": "selected question"}, 200)
	thread := first["conversation_id"].(string)
	owner.call("POST", path+"chat", obj{"config_id": cfg, "conversation_id": thread, "request_id": store.ID(), "message": "unrelated later turn"}, 200)
	id := store.ID()
	chat := obj{"config_id": cfg, "request_id": id, "conversation_id": thread, "message": "diagnose this", "diagnose_turn": 1, "approval_mode": "manual"}
	owner.call("POST", path+"runs", obj{"id": id, "chat": chat}, 202)
	check := taskService(repo, func(r *http.Request) (*http.Response, error) {
		raw, err := io.ReadAll(r.Body)
		if err != nil || bytes.Contains(raw, []byte(`"tools":`)) || !bytes.Contains(raw, []byte("selected question")) || !bytes.Contains(raw, []byte("original answer")) || bytes.Contains(raw, []byte("unrelated later turn")) {
			t.Error("diagnosis must select exactly the requested exchange without tools")
		}
		return modelReply(obj{"role": "assistant", "content": "No changes were proposed."}), nil
	})
	if !check.RunNextTask(t.Context()) {
		t.Fatal("missing background diagnosis")
	}
	doc := owner.call("GET", path+"conversations/"+thread, nil, 200)
	turns := doc["turns"].([]any)
	if len(turns) != 3 || turns[2].(obj)["diagnose_turn"] != float64(1) || turns[2].(obj)["reply"] != "No changes were proposed." {
		t.Fatal("missing diagnosis in history")
	}
}
