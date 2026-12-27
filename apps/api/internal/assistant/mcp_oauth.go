package assistant

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/url"
	"strconv"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"github.com/jackc/pgx/v5"
)

// Never attach these private fields to MCPConnection, the public API model.
type mcpFlow struct {
	Server             mcpIssuer
	Verifier, Redirect string
}
type mcpGrant struct {
	AccessToken, RefreshToken     string
	TokenEndpoint, RevokeEndpoint string
	ExpiresAt                     *time.Time
}

func (c MCPConnection) grantID() string {
	return "mcp-grant:" + c.ID + ":" + identity.Hash(string(mustJSON([]string{c.URL, c.OAuthClientID, c.OAuthIssuer, c.OAuthScope})))
}
func (s *Service) openMCPGrant(c MCPConnection, team string) (mcpGrant, error) {
	raw, err := s.open(Config{ID: c.grantID(), secret: c.secret, owner: c.owner}, team)
	if err != nil {
		return mcpGrant{}, err
	}
	var grant mcpGrant
	if json.Unmarshal([]byte(raw), &grant) != nil || grant.AccessToken == "" {
		return mcpGrant{}, invalid("请重新连接 MCP OAuth")
	}
	return grant, nil
}
func (s *Service) sealMCPGrant(c MCPConnection, team string, grant mcpGrant) ([]byte, error) {
	owner := ""
	if c.owner != nil {
		owner = *c.owner
	}
	return s.seal(c.grantID(), team, owner, string(mustJSON(grant)))
}
func (s *Service) managedOAuth(ctx context.Context, p identity.Principal, id string, revision int) (MCPConnection, error) {
	c, err := s.mcp(ctx, p, id)
	if err != nil {
		return MCPConnection{}, err
	}
	if p.Kind != "session" || !c.Editable {
		return MCPConnection{}, identity.Denied("无权管理此连接")
	}
	if c.AuthType != "oauth" || c.Revision != revision {
		return MCPConnection{}, conflict()
	}
	return c, nil
}
func oauthNonce() string {
	var b [32]byte
	rand.Read(b[:])
	return base64.RawURLEncoding.EncodeToString(b[:])
}

// StartMCPOAuth binds a ten-minute authorization to a single browser session,
// connection revision, member and team. Only the digest of state is stored.
func (s *Service) StartMCPOAuth(ctx context.Context, p identity.Principal, id string, revision int, session, redirect string) (string, error) {
	c, err := s.managedOAuth(ctx, p, id, revision)
	if err != nil {
		return "", err
	}
	if session == "" || c.OAuthStatus == "connected" {
		return "", conflict()
	}
	server, scope, err := s.discoverMCP(ctx, c)
	if err != nil {
		return "", err
	}
	state, verifier := oauthNonce(), oauthNonce()
	digest := identity.Hash(state)
	flow := mcpFlow{Server: server, Verifier: verifier, Redirect: redirect}
	secret, err := s.seal("mcp-flow:"+digest+":"+c.grantID(), p.TeamID, p.UserID, string(mustJSON(flow)))
	if err != nil {
		return "", err
	}
	_, err = s.Pool.Exec(ctx, `INSERT INTO assistant_mcp_oauth_flows(connection_id,team_id,user_id,revision,session_hash,state_hash,secret,expires_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '10 minutes')
   ON CONFLICT(connection_id) DO UPDATE SET user_id=excluded.user_id,revision=excluded.revision,
   session_hash=excluded.session_hash,state_hash=excluded.state_hash,secret=excluded.secret,expires_at=excluded.expires_at`, id, p.TeamID, p.UserID, revision, session, digest, secret)
	if err != nil {
		return "", err
	}
	challenge := sha256.Sum256([]byte(verifier))
	params := url.Values{"response_type": {"code"}, "client_id": {c.OAuthClientID}, "state": {state}, "resource": {c.URL},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(challenge[:])}, "code_challenge_method": {"S256"}, "redirect_uri": {redirect}}
	if scope != "" {
		params.Set("scope", scope)
	}
	return server.Authorize + "?" + params.Encode(), nil
}

// Once the issuer has answered, its grant change is irreversible. Detach only
// the bounded local save from browser cancellation, never the HTTP exchange.
func grantSaveContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
}

// Consume the state before exchanging a code, including cancellation and
// failed exchanges. Never include codes, browser state or issuer errors in a
// redirect or a log message.
func (s *Service) FinishMCPOAuth(ctx context.Context, p identity.Principal, session, redirect string, params url.Values) string {
	if p.Kind != "session" || session == "" || len(params["state"]) != 1 || len(params.Get("state")) != 43 {
		return "failed"
	}
	digest := identity.Hash(params.Get("state"))
	var id string
	var secret []byte
	var revision int
	err := s.Pool.QueryRow(ctx, `DELETE FROM assistant_mcp_oauth_flows
   WHERE state_hash=$1 AND team_id=$2 AND user_id=$3 AND session_hash=$4 AND expires_at>now()
   RETURNING connection_id,revision,secret`, digest, p.TeamID, p.UserID, session).Scan(&id, &revision, &secret)
	if err != nil {
		return "failed"
	}
	c, err := s.managedOAuth(ctx, p, id, revision)
	if err != nil {
		return "failed"
	}
	raw, err := s.open(Config{ID: "mcp-flow:" + digest + ":" + c.grantID(), secret: secret, owner: &p.UserID}, p.TeamID)
	var flow mcpFlow
	if err != nil || json.Unmarshal([]byte(raw), &flow) != nil || flow.Redirect != redirect {
		return "failed"
	}
	if _, ok := params["error"]; ok {
		if params.Get("error") == "access_denied" {
			return "cancelled"
		}
		return "failed"
	}
	if len(params["code"]) != 1 || !oauthASCII(params.Get("code"), 8192) {
		return "failed"
	}
	if flow.Server.RequireISS || params.Has("iss") {
		if len(params["iss"]) != 1 || params.Get("iss") != flow.Server.Issuer {
			return "failed"
		}
	}
	form := url.Values{"grant_type": {"authorization_code"}, "code": {params.Get("code")}, "code_verifier": {flow.Verifier}, "redirect_uri": {redirect}}
	grant, err := s.mcpExchange(ctx, c, mcpGrant{TokenEndpoint: flow.Server.Token, RevokeEndpoint: flow.Server.Revoke}, form)
	if err != nil {
		return "failed"
	}
	sealed, err := s.sealMCPGrant(c, p.TeamID, grant)
	if err != nil {
		return "failed"
	}
	saveCtx, finish := grantSaveContext(ctx)
	defer finish()
	tag, err := s.Pool.Exec(saveCtx, `UPDATE assistant_mcp_connections SET secret=$4,oauth_expires_at=$5,
  oauth_status='connected',oauth_refreshable=$6,oauth_revocable=$7,
  tools='[]',approved_tools='[]',verified_at=NULL,revision=revision+1,updated_at=now()
  WHERE id=$1 AND team_id=$2 AND revision=$3 AND auth_type='oauth'`, id, p.TeamID, revision, sealed, grant.ExpiresAt, grant.RefreshToken != "", grant.RevokeEndpoint != "")
	if err != nil || tag.RowsAffected() != 1 {
		return "failed"
	}
	return "connected"
}

var errGrantRejected = errors.New("invalid_grant")

func (s *Service) mcpExchange(ctx context.Context, c MCPConnection, grant mcpGrant, form url.Values) (mcpGrant, error) {
	form.Set("client_id", c.OAuthClientID)
	form.Set("resource", c.URL)
	started := time.Now().UTC()
	resp, err := s.oauthRequest(ctx, grant.TokenEndpoint, form, "application/json")
	if err != nil {
		return mcpGrant{}, err
	}
	defer resp.Body.Close()
	b, err := readBody(resp.Body)
	var out struct {
		Access  string      `json:"access_token"`
		Refresh string      `json:"refresh_token"`
		Type    string      `json:"token_type"`
		Expires json.Number `json:"expires_in"`
		Error   string      `json:"error"`
	}
	if err != nil || json.Unmarshal(b, &out) != nil {
		return mcpGrant{}, invalid("MCP OAuth 服务响应无效")
	}
	if resp.StatusCode == 400 && out.Error == "invalid_grant" {
		return mcpGrant{}, errGrantRejected
	}
	if resp.StatusCode != 200 || out.Error != "" || !strings.EqualFold(out.Type, "Bearer") || !oauthASCII(out.Access, 16384) || out.Refresh != "" && !oauthASCII(out.Refresh, 16384) {
		return mcpGrant{}, invalid("MCP OAuth 授权失败，请重试")
	}
	grant.AccessToken = out.Access
	if out.Refresh != "" {
		grant.RefreshToken = out.Refresh
	}
	grant.ExpiresAt = nil
	if out.Expires != "" {
		seconds, err := strconv.ParseInt(out.Expires.String(), 10, 32)
		if err != nil || seconds <= 0 {
			return mcpGrant{}, invalid("MCP OAuth 服务响应无效")
		}
		expiry := started.Add(time.Duration(seconds) * time.Second)
		grant.ExpiresAt = &expiry
	}
	return grant, nil
}

func (s *Service) RefreshMCPOAuth(ctx context.Context, p identity.Principal, id string, revision int) (MCPConnection, error) {
	c, err := s.managedOAuth(ctx, p, id, revision)
	if err != nil {
		return MCPConnection{}, err
	}
	return s.refreshMCP(ctx, p, c)
}

// Serialize rotating refresh tokens across processes. Waiting callers use the
// new encrypted token without spending the same refresh token again. No
// revision bump on rotation: approvals still refer to the same grant.
func (s *Service) refreshMCP(ctx context.Context, p identity.Principal, original MCPConnection) (MCPConnection, error) {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return MCPConnection{}, err
	}
	defer tx.Rollback(context.Background())
	c, err := scanMCP(tx.QueryRow(ctx, `SELECT `+mcpColumns+` FROM assistant_mcp_connections
 WHERE id=$1 AND team_id=$2 AND (owner_id IS NULL OR owner_id=$3) AND revision=$4 FOR UPDATE`, original.ID, p.TeamID, p.UserID, original.Revision), p)
	if err != nil || c.AuthType != "oauth" {
		return MCPConnection{}, conflict()
	}
	if !bytes.Equal(c.secret, original.secret) {
		return c, nil
	}
	if !c.OAuthRefreshable {
		return MCPConnection{}, invalid("请重新连接 MCP OAuth")
	}
	grant, err := s.openMCPGrant(c, p.TeamID)
	if err != nil {
		return MCPConnection{}, err
	}
	grant, err = s.mcpExchange(ctx, c, grant, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {grant.RefreshToken}})
	rejected := errors.Is(err, errGrantRejected)
	if err != nil && !rejected {
		return MCPConnection{}, err
	}
	saveCtx, finish := grantSaveContext(ctx)
	defer finish()
	if rejected {
		if err = forgetMCP(saveCtx, tx, c, p.TeamID, "revoked"); err != nil {
			return MCPConnection{}, err
		}
		if err = tx.Commit(saveCtx); err != nil {
			return MCPConnection{}, err
		}
		return MCPConnection{}, invalid("MCP OAuth 授权已撤销，请重新连接")
	}
	sealed, err := s.sealMCPGrant(c, p.TeamID, grant)
	if err != nil {
		return MCPConnection{}, err
	}
	if _, err = tx.Exec(saveCtx, `UPDATE assistant_mcp_connections SET secret=$2,oauth_expires_at=$3,updated_at=now() WHERE id=$1`, c.ID, sealed, grant.ExpiresAt); err != nil {
		return MCPConnection{}, err
	}
	if err = tx.Commit(saveCtx); err != nil {
		return MCPConnection{}, err
	}
	c.secret, c.OAuthExpiresAt, c.OAuthStatus = sealed, grant.ExpiresAt, "connected"
	return c, nil
}

// Used for rejected refresh grants and both local and remote revocation.
// Invalidate pending authorizations and all previously approved tools too.
func forgetMCP(ctx context.Context, tx pgx.Tx, c MCPConnection, team, status string) error {
	tag, err := tx.Exec(ctx, `UPDATE assistant_mcp_connections SET secret=''::bytea,oauth_status=$4,
 oauth_expires_at=NULL,oauth_refreshable=false,oauth_revocable=false,
 revision=revision+1,tools='[]',approved_tools='[]',verified_at=NULL,updated_at=now()
 WHERE id=$1 AND team_id=$2 AND revision=$3`, c.ID, team, c.Revision, status)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return conflict()
	}
	_, err = tx.Exec(ctx, `DELETE FROM assistant_mcp_oauth_flows WHERE connection_id=$1`, c.ID)
	return err
}

type MCPDisconnectResult struct {
	MCPConnection
	RevocationConfirmed bool `json:"revocation_confirmed"`
}

func (s *Service) DisconnectMCPOAuth(ctx context.Context, p identity.Principal, id string, revision int, revoke bool) (MCPDisconnectResult, error) {
	var result MCPDisconnectResult
	c, err := s.managedOAuth(ctx, p, id, revision)
	if err != nil {
		return result, err
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(context.Background())
	// Read the latest credential after a racing refresh.
	if err = tx.QueryRow(ctx, `SELECT secret FROM assistant_mcp_connections WHERE id=$1 AND team_id=$2 AND revision=$3 FOR UPDATE`, id, p.TeamID, revision).Scan(&c.secret); err != nil {
		return result, conflict()
	}
	status := "disconnected"
	if revoke {
		status = "revoked"
	}
	if err = forgetMCP(ctx, tx, c, p.TeamID, status); err != nil {
		return result, err
	}
	if err = tx.Commit(ctx); err != nil {
		return result, err
	}
	// Commit the local revocation before contacting the issuer. Failure or lack
	// of a remote endpoint must never leave the connection usable in CoFlow.
	if revoke && c.OAuthRevocable {
		grant, err := s.openMCPGrant(c, p.TeamID)
		if err == nil {
			result.RevocationConfirmed = s.revokeGrant(ctx, c, grant)
		}
	}
	result.MCPConnection, err = s.mcp(ctx, p, id)
	return result, err
}

func (s *Service) revokeGrant(ctx context.Context, c MCPConnection, grant mcpGrant) bool {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	confirmed := true
	for _, token := range []struct{ hint, value string }{{"refresh_token", grant.RefreshToken}, {"access_token", grant.AccessToken}} {
		if token.value == "" {
			continue
		}
		form := url.Values{"client_id": {c.OAuthClientID}, "token_type_hint": {token.hint}, "token": {token.value}}
		resp, err := s.oauthRequest(ctx, grant.RevokeEndpoint, form, "application/json")
		if err != nil {
			confirmed = false
			continue
		}
		resp.Body.Close()
		if resp.StatusCode != 200 {
			confirmed = false
		}
	}
	return confirmed
}

// Recheck before each RPC, including tools/call after a manifest fetch.
// Session cleanup may follow a verification that advanced the revision.
func (m *mcpSession) checkGrant(ctx context.Context, closing bool) error {
	if m.c.AuthType != "oauth" {
		return nil
	}
	var valid bool
	err := m.s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM assistant_mcp_connections
 WHERE id=$1 AND team_id=$2 AND secret=$3 AND oauth_status='connected'
 AND (oauth_expires_at IS NULL OR oauth_expires_at>now()) AND ($4 OR revision=$5))`, m.c.ID, m.team, m.c.secret, closing, m.c.Revision).Scan(&valid)
	if err != nil {
		return err
	}
	if !valid {
		return invalid("MCP OAuth 授权失效，请续期或重新连接")
	}
	return nil
}
