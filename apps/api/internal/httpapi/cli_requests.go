package httpapi

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

//go:embed cli_browser.json
var cliBrowserRegistry []byte

type cliRoute struct {
	Method, Path string
	Flags        []string
}

var cliRoutes = func() map[string]cliRoute {
	var routes map[string]cliRoute
	if err := json.Unmarshal(cliBrowserRegistry, &routes); err != nil {
		panic(err)
	}
	return routes
}()

type cliDraft struct {
	Command string          `json:"command"`
	Method  string          `json:"method"`
	Path    string          `json:"path"`
	Body    json.RawMessage `json:"body,omitempty"`
	TeamID  string          `json:"team_id"`
	UserID  string          `json:"user_id"`
}

const tokenPermissionsCommand = "auth permissions"

func (d *cliDraft) decode(c *gin.Context) bool {
	fields := map[string]any{
		"command": &d.Command, "method": &d.Method, "path": &d.Path, "body": &d.Body,
		"team_id": &d.TeamID, "user_id": &d.UserID, "server": new(string),
	}
	var requestID string
	if c.Param("id") != "" {
		// The reviewing browser can send the receipt metadata back on rejection.
		fields["request_id"] = &requestID
		fields["status"], fields["expires_at"], fields["review_url"] = new(string), new(string), new(string)
	}
	return decodeExactObject(http.MaxBytesReader(c.Writer, c.Request.Body, 128<<10), fields) &&
		(requestID == "" || requestID == c.Param("id"))
}

// Validate what the browser will display, but never dispatch to an arbitrary
// route. The existing handler always checks the current session's permissions.
func (d cliDraft) valid() bool {
	rule, ok := cliRoutes[d.Command]
	if !ok || d.Method != rule.Method || strings.ContainsAny(d.Path, "#\\") || strings.Count(d.Path, "?") > 1 {
		return false
	}
	path, query, _ := strings.Cut(d.Path, "?")
	parts, want := strings.Split(path, "/"), strings.Split(rule.Path, "/")
	if len(parts) != len(want) {
		return false
	}
	for i, s := range want {
		if strings.HasPrefix(s, "{") {
			id, err := url.PathUnescape(parts[i])
			if err != nil || id == "" || id == "." || id == ".." || strings.ContainsAny(id, "/\\%?#\x00\n\r") {
				return false
			}
		} else if parts[i] != s {
			return false
		}
	}
	if d.Method != "GET" {
		return path == d.Path
	}
	if len(d.Body) > 0 {
		return false
	}
	args, err := url.ParseQuery(query)
	if err != nil {
		return false
	}
	for key, values := range args {
		found := false
		for _, flag := range rule.Flags {
			if strings.ReplaceAll(strings.TrimPrefix(flag, "--"), "-", "_") == key {
				found = true
			}
		}
		if !found || len(values) != 1 {
			return false
		}
	}
	return true
}

func (d cliDraft) fingerprint() (string, error) {
	var obj map[string]any
	if len(d.Body) > 0 {
		// Keep exact numbers so confirmation cannot silently round a large ID.
		dec := json.NewDecoder(bytes.NewReader(d.Body))
		dec.UseNumber()
		if dec.Decode(&obj) != nil || obj == nil || dec.Decode(new(any)) != io.EOF {
			return "", identity.Invalid("无效的 CLI 请求")
		}
		if !publicAIReview(d.Command, obj) {
			return "", identity.Invalid("无效的 CLI 请求")
		}
	}
	raw, err := json.Marshal([]any{d.Command, d.Method, d.Path, obj})
	if err != nil {
		return "", err
	}
	return identity.Hash(string(raw)), nil
}

// Tracked drafts can be copied between the terminal and the browser. Only
// public connection metadata may travel this way, even from older clients.
// Secret-bearing local drafts use the signed-in settings handler directly.
func publicAIReview(command string, fields map[string]any) bool {
	if !strings.HasPrefix(command, "ai ") {
		return true
	}
	for key, value := range fields {
		switch {
		case strings.HasPrefix(command, "ai mcp-oauth-"):
			if key != "expected_revision" {
				return false
			}
		case command == "ai budget-set":
			if key != "limit" && key != "expected_revision" {
				return false
			}
		case command == "ai mcp-create":
			switch key {
			case "name", "scope", "id", "revision", "auth_type", "url", "oauth_client_id", "oauth_scope", "oauth_issuer":
			default:
				return false
			}
		case command == "ai models", strings.HasPrefix(command, "ai config-"), strings.HasPrefix(command, "ai web-config-"):
			switch strings.ToLower(key) {
			case "api_key", "verification_token", "token", "client_secret":
				return false
			}
		default:
			continue
		}
		switch strings.ToLower(key) {
		case "url", "oauth_issuer", "base_url":
			if value != "" {
				raw, _ := value.(string)
				u, err := url.Parse(raw)
				if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
					return false
				}
			}
		}
	}
	return true
}

// Pending expiry is a projection. Reading status must never execute a command,
// refresh a deadline, or expose a response from the browser session.
const receiptFields = `id,command,CASE WHEN state='pending' AND expires_at<=now() THEN 'expired'
 WHEN state='executing' AND decided_at<now()-interval '15 minutes' THEN 'unknown'
 ELSE state END,created_at,expires_at,decided_at,http_status`

func receipt(row pgx.Row) (gin.H, error) {
	var id, command, state string
	var created, expires time.Time
	var decided *time.Time
	var status *int
	err := row.Scan(&id, &command, &state, &created, &expires, &decided, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, store.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	v := gin.H{"request_id": id, "command": command, "status": state, "created_at": created, "expires_at": expires}
	if decided != nil {
		v["decided_at"] = decided
	}
	if status != nil {
		v["result"] = gin.H{"ok": state == "succeeded", "http_status": *status}
	}
	return v, nil
}

func registerCLIRequests(r *gin.RouterGroup, s *identity.Service) {
	g := r.Group("/api/v1/cli/requests")
	tokenOnly := func(c *gin.Context) {
		if principal(c).Kind != "token" {
			fail(c, identity.Denied("请使用原 CLI 凭证"))
			c.Abort()
			return
		}
		c.Next()
	}
	g.POST("", tokenOnly, func(c *gin.Context) {
		p := principal(c)
		var d cliDraft
		if !d.decode(c) || d.UserID != p.UserID || d.TeamID != p.TeamID || !d.valid() {
			fail(c, identity.Invalid("无效的 CLI 请求"))
			return
		}
		var edit tokenScopeEdit
		if d.Command == tokenPermissionsCommand && (!edit.decode(bytes.NewReader(d.Body)) || edit.confirmExpansion == nil) {
			fail(c, identity.Invalid("无效的凭证权限"))
			return
		}
		hash, err := d.fingerprint()
		if err != nil {
			fail(c, err)
			return
		}
		ctx := c.Request.Context()
		tx, err := s.Pool.Begin(ctx)
		if err != nil {
			fail(c, err)
			return
		}
		defer tx.Rollback(ctx)
		if d.Command == tokenPermissionsCommand {
			id := strings.TrimPrefix(d.Path, "/tokens/")
			_, err = identity.CheckTokenScopeEdit(ctx, tx, p, id, edit.expected, edit.scopes, *edit.confirmExpansion)
		} else {
			_, err = tx.Exec(ctx, `SELECT id FROM agent_tokens WHERE id=$1 FOR UPDATE`, p.TokenID)
		}
		if err != nil {
			fail(c, err)
			return
		}
		if _, err = tx.Exec(ctx, `DELETE FROM cli_requests WHERE id IN (SELECT id FROM cli_requests WHERE created_at<now()-interval '30 days' LIMIT 200)`); err != nil {
			fail(c, err)
			return
		}
		v, err := receipt(tx.QueryRow(ctx, `INSERT INTO cli_requests(id,team_id,user_id,token_id,command,fingerprint)
            SELECT $1,$2,$3,$4,$5,$6 WHERE (SELECT count(*) FROM cli_requests WHERE token_id=$4 AND created_at>now()-interval '1 hour')<100
            RETURNING `+receiptFields, store.ID(), p.TeamID, p.UserID, p.TokenID, d.Command, hash))
		if errors.Is(err, store.ErrNotFound) {
			fail(c, &identity.Error{Status: 429, Message: "CLI 请求过多，请稍后重试"})
			return
		}
		if err == nil {
			err = tx.Commit(ctx)
		}
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(201, v)
	})
	g.GET("/:id", tokenOnly, func(c *gin.Context) {
		p := principal(c)
		v, err := receipt(s.Pool.QueryRow(c.Request.Context(), `SELECT `+receiptFields+` FROM cli_requests WHERE id=$1 AND team_id=$2 AND user_id=$3 AND token_id=$4 AND created_at>now()-interval '30 days'`, c.Param("id"), p.TeamID, p.UserID, p.TokenID))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	g.POST("/:id/reject", sessionOnly, func(c *gin.Context) {
		var d cliDraft
		p := principal(c)
		if !d.decode(c) || !d.valid() || d.TeamID != p.TeamID || d.UserID != p.UserID {
			fail(c, identity.Invalid("无效的 CLI 请求"))
			return
		}
		if err := claimCLIRequest(c, s, c.Param("id"), d, "rejected"); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"status": "rejected"})
	})
}

func claimCLIRequest(c *gin.Context, s *identity.Service, id string, d cliDraft, state string) error {
	p := principal(c)
	// Reject ambiguous fields before claiming the receipt, even if the last
	// occurrence would match the approved request's fingerprint.
	if d.Command == tokenPermissionsCommand {
		var edit tokenScopeEdit
		if !edit.decode(bytes.NewReader(d.Body)) {
			return identity.Invalid("无效的凭证权限")
		}
	}
	hash, err := d.fingerprint()
	if err != nil {
		return err
	}
	tag, err := s.Pool.Exec(c.Request.Context(), `UPDATE cli_requests r SET state=$1, decided_at=clock_timestamp()
        WHERE r.id=$2 AND r.team_id=$3 AND r.user_id=$4 AND r.fingerprint=$5 AND r.state='pending'
        AND r.expires_at>clock_timestamp() AND EXISTS (SELECT 1 FROM agent_tokens a WHERE a.id=r.token_id
          AND a.team_id=r.team_id AND a.user_id=r.user_id AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at>clock_timestamp()))`, state, id, p.TeamID, p.UserID, hash)
	if err == nil && tag.RowsAffected() != 1 {
		return &identity.Error{Status: 409, Message: "CLI 请求已处理、已过期或与原请求不符"}
	}
	return err
}

// Claim atomically before entering the normal route. A concurrent confirmation,
// rejection or replay cannot enter it again, even if the first response is lost.
func executeCLIRequest(c *gin.Context, s *identity.Service, id string) {
	p := principal(c)
	if p.Kind != "session" || c.GetHeader("X-CoFlow-CLI-User") != p.UserID || c.GetHeader("X-CoFlow-CLI-Team") != p.TeamID {
		fail(c, identity.Denied("请使用原账号在网页确认"))
		c.Abort()
		return
	}
	body, err := io.ReadAll(io.LimitReader(c.Request.Body, (128<<10)+1))
	if err != nil || len(body) > 128<<10 {
		fail(c, identity.Invalid("无效的 CLI 请求"))
		c.Abort()
		return
	}
	c.Request.Body = io.NopCloser(bytes.NewReader(body))
	draft := cliDraft{Command: c.GetHeader("X-CoFlow-CLI-Command"), Method: c.Request.Method,
		Path: strings.TrimPrefix(c.Request.URL.RequestURI(), "/api/v1"), Body: body}
	if !draft.valid() {
		fail(c, identity.Invalid("无效的 CLI 请求"))
		c.Abort()
		return
	}
	if err := claimCLIRequest(c, s, id, draft, "executing"); err != nil {
		fail(c, err)
		c.Abort()
		return
	}
	defer func() {
		code := c.Writer.Status()
		state := "failed"
		if code >= 200 && code < 300 {
			state = "succeeded"
		}
		if v := recover(); v != nil {
			finishCLIRequest(s, id, "failed", 500)
			panic(v)
		}
		finishCLIRequest(s, id, state, code)
	}()
	c.Next()
}

func finishCLIRequest(s *identity.Service, id, state string, code int) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Never rerun the business action on a missing acknowledgement.
	if _, err := s.Pool.Exec(ctx, `UPDATE cli_requests SET state=$2,http_status=$3 WHERE id=$1 AND state='executing'`, id, state, code); err != nil {
		log.Printf("CLI receipt update failed for %s", id)
	}
}
