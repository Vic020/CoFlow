package assistant

import (
	"encoding/base64"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
)

func TestMCPOAuthDiscoveryFallbackAndSafety(t *testing.T) {
	const resource = "https://mcp.example.test/mcp"
	const issuer = "https://issuer.example.test/tenant"
	const metadata = `{"issuer":"https://issuer.example.test/tenant","authorization_endpoint":"https://issuer.example.test/authorize","token_endpoint":"https://issuer.example.test/token","revocation_endpoint":"https://issuer.example.test/revoke","code_challenge_methods_supported":["S256"]}`
	tests := []struct {
		name, doc string
		valid     bool
	}{
		{"path issuer and OIDC", metadata, true},
		{"issuer mismatch", strings.Replace(metadata, "/tenant", "/other", 1), false},
		{"unadvertised PKCE", strings.Replace(metadata, "S256", "plain", 1), false},
		{"insecure endpoint", strings.Replace(metadata, "https://issuer.example.test/token", "http://issuer.example.test/token", 1), false},
		{"private token endpoint", strings.Replace(metadata, "issuer.example.test/token", "127.0.0.1/token", 1), false},
		{"foreign revocation endpoint", strings.Replace(metadata, "issuer.example.test/revoke", "other.example.test/revoke", 1), false},
		{"foreign browser destination", strings.Replace(metadata, "issuer.example.test/authorize", "other.example.test/authorize", 1), false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			reached := []string{}
			s := Service{Client: &http.Client{Transport: mcpTransport(func(r *http.Request) (*http.Response, error) {
				reached = append(reached, r.URL.String())
				status := 404
				body := ""
				switch r.URL.Path {
				case "/.well-known/oauth-protected-resource":
					body = fmt.Sprintf(`{"resource":%q,"authorization_servers":[%q]}`, resource, issuer)
					status = 200
				case "/tenant/.well-known/openid-configuration":
					body = tc.doc
					status = 200
				}
				return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
			})}}
			out, scope, err := s.discoverMCP(t.Context(), MCPConnection{URL: resource, OAuthScope: "read offline_access"})
			if (err == nil) != tc.valid {
				t.Fatalf("valid=%t err=%v", tc.valid, err)
			}
			if tc.valid && (out.Issuer != issuer || scope != "read offline_access") {
				t.Fatal("unexpected discovery result")
			}
			if !slices.Equal(reached, []string{resource, "https://mcp.example.test/.well-known/oauth-protected-resource/mcp", "https://mcp.example.test/.well-known/oauth-protected-resource", "https://issuer.example.test/.well-known/oauth-authorization-server/tenant", "https://issuer.example.test/.well-known/openid-configuration/tenant", issuer + "/.well-known/openid-configuration"}) {
				t.Fatal("incorrect discovery order")
			}
		})
	}
}

func TestMCPOAuthRejectsPrivateAndRedirectDestinations(t *testing.T) {
	calls := 0
	s := Service{Client: &http.Client{Transport: mcpTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 307, Header: http.Header{"Location": []string{"https://next.example.test/token"}}, Body: io.NopCloser(strings.NewReader("private response should never surface"))}, nil
	})}}
	for _, raw := range []string{"https://127.0.0.1", "https://[::1]/", "http://example.test/", "https://192.168.1.1/", "https://example.test:8080", "https://user@example.test/", "https://example.test/?bad", "https://example.test/#bad", "https://localhost"} {
		if _, err := s.oauthRequest(t.Context(), raw, nil, "application/json"); err == nil {
			t.Fatal("unsafe destination")
		}
	}
	if calls != 0 {
		t.Fatal("disallowed endpoint reached transport")
	}
	_, err := s.mcpExchange(t.Context(), MCPConnection{OAuthClientID: "public"}, mcpGrant{TokenEndpoint: "https://issuer.example.test/token"}, url.Values{"code": {"synthetic-only"}})
	if err == nil || calls != 1 || strings.Contains(err.Error(), "private response") {
		t.Fatal("redirect or error disclosure")
	}
}

func TestMCPOAuthGrantBindings(t *testing.T) {
	s := Service{Key: base64.StdEncoding.EncodeToString(make([]byte, 32))}
	owner := "one"
	c := MCPConnection{ID: "one", AuthType: "oauth", owner: &owner, URL: "https://mcp.example.test/read", OAuthClientID: "registered-client"}
	sealed, err := s.sealMCPGrant(c, "team", mcpGrant{AccessToken: "fixture-access", RefreshToken: "fixture-refresh"})
	if err != nil {
		t.Fatal(err)
	}
	c.secret = sealed
	if _, err = s.openMCPGrant(c, "team"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.openMCPGrant(c, "other"); err == nil {
		t.Fatal("team substitution")
	}
	for _, change := range []func(*MCPConnection){
		func(v *MCPConnection) { v.ID = "different" },
		func(v *MCPConnection) { v.URL = "https://different.example.test" },
		func(v *MCPConnection) { v.owner = nil },
		func(v *MCPConnection) { v.OAuthClientID = "different" },
		func(v *MCPConnection) { v.OAuthScope = "different" },
		func(v *MCPConnection) { v.OAuthIssuer = "https://different.example.test" },
	} {
		altered := c
		change(&altered)
		if _, err = s.openMCPGrant(altered, "team"); err == nil {
			t.Fatal("unexpected credential reuse")
		}
	}
}
