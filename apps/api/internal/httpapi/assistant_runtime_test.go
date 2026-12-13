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

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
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
		if calls == 6 {
			if payload["tools"] != nil {
				t.Fatal("summary may not call tools")
			}
			return modelReply(map[string]any{"role": "assistant", "content": "Verified summary."}), nil
		}
		if calls > 6 || payload["tools"] == nil {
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
		if calls != 6 || !strings.Contains(text, "event: done") || !strings.Contains(text, "Verified summary.") || strings.Contains(text, "event: error") {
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
