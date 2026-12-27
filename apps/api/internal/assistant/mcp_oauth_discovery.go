package assistant

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// CoFlow is a preregistered public client. All endpoints, including discovery
// and revocation, use the same public-only HTTPS transport as read-only MCP.
type mcpIssuer struct {
	Issuer     string   `json:"issuer"`
	Authorize  string   `json:"authorization_endpoint"`
	Token      string   `json:"token_endpoint"`
	Revoke     string   `json:"revocation_endpoint"`
	PKCE       []string `json:"code_challenge_methods_supported"`
	RequireISS bool     `json:"authorization_response_iss_parameter_supported"`
}

func (c *MCPConnection) validateAuth() error {
	if c.AuthType == "" {
		c.AuthType = "bearer"
	}
	if c.AuthType == "bearer" {
		if c.OAuthClientID != "" || c.OAuthScope != "" || c.OAuthIssuer != "" {
			return invalid("MCP 配置无效")
		}
		return nil
	}
	c.OAuthClientID = strings.TrimSpace(c.OAuthClientID)
	c.OAuthScope = strings.Trim(c.OAuthScope, " ")
	c.OAuthIssuer = strings.TrimSpace(c.OAuthIssuer)
	if c.AuthType != "oauth" || c.Token != "" || !oauthASCII(c.OAuthClientID, 512) || !oauthScope(c.OAuthScope) {
		return invalid("MCP OAuth 配置无效")
	}
	if c.OAuthIssuer != "" && !oauthURL(c.OAuthIssuer) {
		return invalid("MCP OAuth 授权服务器地址无效")
	}
	return nil
}

func oauthScope(v string) bool {
	if v == "" {
		return true
	}
	if len(v) > 512 {
		return false
	}
	for _, scope := range strings.Split(v, " ") {
		if !oauthASCII(scope, 512) || strings.ContainsAny(scope, `"\`) {
			return false
		}
	}
	return true
}

func oauthASCII(v string, limit int) bool {
	if len(v) == 0 || len(v) > limit {
		return false
	}
	for _, r := range v {
		if r < 0x21 || r > 0x7e {
			return false
		}
	}
	return true
}

func oauthURL(raw string) bool {
	if !oauthASCII(raw, 2048) || strings.ContainsAny(raw, "?#\\") {
		return false
	}
	_, err := endpoint(raw)
	return err == nil
}

func (s *Service) oauthRequest(ctx context.Context, raw string, form url.Values, accept string) (*http.Response, error) {
	if !oauthURL(raw) {
		return nil, invalid("MCP OAuth 服务地址无效")
	}
	var body io.Reader
	method := "GET"
	if form != nil {
		method = "POST"
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, raw, body)
	if err != nil {
		return nil, invalid("MCP OAuth 服务地址无效")
	}
	req.Header.Set("Accept", accept)
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	client := *s.client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		return nil, invalid("MCP OAuth 服务连接失败，请重试")
	}
	return resp, nil
}

func (s *Service) metadata(ctx context.Context, raw string, v any) (bool, error) {
	resp, err := s.oauthRequest(ctx, raw, nil, "application/json")
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 404 || resp.StatusCode == 405 {
		return false, nil
	}
	body, err := readBody(resp.Body)
	if resp.StatusCode != 200 || err != nil || json.Unmarshal(body, v) != nil {
		return false, invalid("MCP OAuth 元数据无效")
	}
	return true, nil
}

var mcpChallenge = regexp.MustCompile(`(?i)(?:^|,)\s*(resource_metadata|scope)\s*=\s*"([^"\\]*)"`)

// Prefer the challenge (RFC 9728), then try the path-specific and origin
// well-known documents. No MCP or CoFlow token is sent during discovery.
func (s *Service) mcpResource(ctx context.Context, c MCPConnection) (string, string, error) {
	resp, err := s.oauthRequest(ctx, c.URL, nil, "text/event-stream")
	if err != nil {
		return "", "", err
	}
	resp.Body.Close()
	var urls []string
	scope := c.OAuthScope
	if resp.StatusCode == 401 {
		for _, header := range resp.Header.Values("WWW-Authenticate") {
			scheme, params, _ := strings.Cut(header, " ")
			if !strings.EqualFold(scheme, "Bearer") {
				continue
			}
			for _, m := range mcpChallenge.FindAllStringSubmatch(params, -1) {
				switch strings.ToLower(m[1]) {
				case "resource_metadata":
					urls = []string{m[2]}
				case "scope":
					if scope == "" && oauthScope(m[2]) {
						scope = m[2]
					}
				}
			}
		}
	}
	if len(urls) == 0 {
		u, _ := url.Parse(c.URL)
		base := "https://" + u.Host + "/.well-known/oauth-protected-resource"
		if path := u.EscapedPath(); path != "" {
			urls = append(urls, base+path)
		}
		urls = append(urls, base)
	}
	for _, addr := range urls {
		var resource struct {
			Resource string   `json:"resource"`
			Servers  []string `json:"authorization_servers"`
		}
		ok, err := s.metadata(ctx, addr, &resource)
		if err != nil {
			return "", "", err
		}
		if !ok {
			continue
		}
		if strings.TrimRight(resource.Resource, "/") != c.URL || len(resource.Servers) == 0 {
			return "", "", invalid("MCP OAuth 资源不匹配")
		}
		return resource.Servers[0], scope, nil
	}
	return "", "", invalid("未找到 MCP 授权服务，请填写授权服务器地址")
}

func (s *Service) discoverMCP(ctx context.Context, c MCPConnection) (mcpIssuer, string, error) {
	issuer, scope := c.OAuthIssuer, c.OAuthScope
	var err error
	if issuer == "" {
		issuer, scope, err = s.mcpResource(ctx, c)
		if err != nil {
			return mcpIssuer{}, "", err
		}
	}
	if !oauthURL(issuer) {
		return mcpIssuer{}, "", invalid("MCP OAuth 授权服务器地址无效")
	}
	u, _ := url.Parse(issuer)
	base := "https://" + u.Host + "/.well-known/"
	path := strings.TrimRight(u.EscapedPath(), "/")
	urls := []string{base + "oauth-authorization-server" + path, base + "openid-configuration" + path}
	if path != "" {
		urls = append(urls, strings.TrimRight(issuer, "/")+"/.well-known/openid-configuration")
	}
	for _, addr := range urls {
		var v mcpIssuer
		ok, err := s.metadata(ctx, addr, &v)
		if err != nil {
			return mcpIssuer{}, "", err
		}
		if !ok {
			continue
		}
		if v.Issuer != issuer || !slices.Contains(v.PKCE, "S256") {
			return mcpIssuer{}, "", invalid("MCP 授权服务器不匹配或不支持 PKCE S256")
		}
		// A metadata document must never redirect browser grants or tokens to a
		// different authority. Pin these endpoints in the encrypted flow and grant.
		for i, raw := range []string{v.Authorize, v.Token, v.Revoke} {
			if i == 2 && raw == "" {
				continue
			}
			parsed, e := url.Parse(raw)
			if e != nil || !oauthURL(raw) || !strings.EqualFold(parsed.Host, u.Host) {
				return mcpIssuer{}, "", invalid("MCP OAuth 服务地址无效")
			}
		}
		return v, scope, nil
	}
	return mcpIssuer{}, "", invalid("未找到 MCP 授权服务，请填写授权服务器地址")
}
