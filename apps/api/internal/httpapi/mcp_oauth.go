package httpapi

import (
	"context"
	"net"
	"net/http"
	"net/url"
	"time"

	"coflow/api/internal/assistant"
	"coflow/api/internal/identity"
	"github.com/gin-gonic/gin"
)

const mcpCallback = "/api/v1/assistant/mcp/oauth/callback"

// Use only the configured public site. Never infer a callback from Host or
// X-Forwarded-* headers. Plain HTTP is limited to local development.
func mcpRedirect() string {
	origin := frontendOrigin()
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return ""
	}
	local := u.Hostname() == "localhost" || net.ParseIP(u.Hostname()).IsLoopback()
	if u.Scheme != "https" && !(u.Scheme == "http" && local) {
		return ""
	}
	return origin + mcpCallback
}

func registerMCPOAuth(g *gin.RouterGroup, s *assistant.Service, session func(*gin.Context) string) {
	limited := g.Group("", assistantLimiter())
	for _, action := range []string{"start", "refresh", "disconnect", "revoke"} {
		routes := g
		if action == "start" || action == "refresh" {
			routes = limited
		}
		routes.POST("/mcp/:id/oauth/"+action, func(c *gin.Context) {
			var in struct {
				Revision int `json:"expected_revision"`
			}
			if !decode(c, &in) {
				return
			}
			ctx, cancel := context.WithTimeout(c.Request.Context(), 22*time.Second)
			defer cancel()
			p, id := principal(c), c.Param("id")
			var result any
			var err error
			switch action {
			case "start":
				redirect := mcpRedirect()
				if redirect == "" {
					fail(c, identity.Invalid("请配置有效的 CoFlow 回调地址"))
					return
				}
				var target string
				target, err = s.StartMCPOAuth(ctx, p, id, in.Revision, session(c), redirect)
				result = gin.H{"authorization_url": target}
			case "refresh":
				result, err = s.RefreshMCPOAuth(ctx, p, id, in.Revision)
			case "disconnect", "revoke":
				result, err = s.DisconnectMCPOAuth(ctx, p, id, in.Revision, action == "revoke")
			}
			if err != nil {
				fail(c, err)
				return
			}
			c.JSON(http.StatusOK, result)
		})
	}
	g.GET("/mcp/oauth/callback", func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 20*time.Second)
		defer cancel()
		result := "failed"
		if redirect := mcpRedirect(); redirect != "" {
			if q, err := url.ParseQuery(c.Request.URL.RawQuery); err == nil {
				result = s.FinishMCPOAuth(ctx, principal(c), session(c), redirect, q)
			}
		}
		// No user-controlled return URL or reflected OAuth values.
		c.Redirect(http.StatusSeeOther, "/assistant?mcp_oauth="+result)
	})
}
