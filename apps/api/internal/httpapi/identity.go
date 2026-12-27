package httpapi

import (
	"coflow/api/internal/identity"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"github.com/gin-gonic/gin"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const sessionCookie = "coflow_session"

type Config struct {
	Identity        *identity.Service
	SecureCookies   bool
	Demo            bool
	AIWorkerContext context.Context
	AIEncryptionKey string
	AIClient        *http.Client
	BootstrapToken  string
}

func principal(c *gin.Context) identity.Principal {
	p, _ := c.Get("principal")
	return p.(identity.Principal)
}
func requirePrincipal(cfg Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		if cfg.Demo {
			c.Set("principal", identity.Principal{UserID: "chen", TeamID: "demo", Role: "admin", Kind: "demo"})
			c.Next()
			return
		}
		raw := ""
		agent := false
		if header := c.GetHeader("Authorization"); header != "" {
			parts := strings.SplitN(header, " ", 2)
			if len(parts) != 2 || parts[0] != "Bearer" {
				fail(c, identity.Unauthorized())
				c.Abort()
				return
			}
			raw = parts[1]
			agent = true
		} else {
			raw, _ = c.Cookie(sessionCookie)
		}
		p, err := cfg.Identity.Authenticate(c.Request.Context(), raw, agent)
		if err != nil {
			fail(c, err)
			c.Abort()
			return
		}
		if user, team := c.GetHeader("X-CoFlow-CLI-User"), c.GetHeader("X-CoFlow-CLI-Team"); user != "" || team != "" {
			if p.Kind != "session" || user != p.UserID || team != p.TeamID {
				c.Header("X-CoFlow-Session-Changed", "1")
				fail(c, &identity.Error{Status: 409, Message: "账号或空间已切换，请重新查看请求"})
				c.Abort()
				return
			}
		}
		if p.LimitedGrant() {
			route := c.FullPath()
			method := c.Request.Method
			allowed := method == http.MethodGet && (route == "/api/v1/meta" || route == "/api/v1/todo-board" || route == "/api/v1/todos" || route == "/api/v1/todos/:id") ||
				method == http.MethodPatch && route == "/api/v1/todos/:id" ||
				method == http.MethodPost && route == "/api/v1/cli/revoke"
			if !allowed {
				fail(c, identity.Denied("此授权仅限指定范围的 Todo"))
				c.Abort()
				return
			}
		}
		c.Set("principal", p)
		if id := c.GetHeader("X-CoFlow-CLI-Request"); id != "" {
			executeCLIRequest(c, cfg.Identity, id)
			return
		}
		c.Next()
	}
}
func requireScope(scope string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !principal(c).Can(scope) {
			fail(c, identity.Denied("凭证没有此操作权限"))
			c.Abort()
			return
		}
		c.Next()
	}
}
func sessionOnly(c *gin.Context) {
	if principal(c).Kind != "session" {
		fail(c, identity.Denied("此操作需要网页登录，Agent 凭证不可管理账号或团队"))
		c.Abort()
		return
	}
	c.Next()
}

type tokenScopeEdit struct {
	scopes, expected []string
	confirmExpansion *bool
}

func (v *tokenScopeEdit) decode(r io.Reader) bool {
	return decodeExactObject(r, map[string]any{
		"scopes": &v.scopes, "expected_scopes": &v.expected, "confirm_expansion": &v.confirmExpansion,
	}) && v.expected != nil && v.scopes != nil
}

// Read one object with exact, non-repeated keys before building a fingerprint
// or applying permissions. encoding/json normally merges duplicate keys.
func decodeExactObject(r io.Reader, fields map[string]any) bool {
	d := json.NewDecoder(r)
	if tok, err := d.Token(); err != nil || tok != json.Delim('{') {
		return false
	}
	for d.More() {
		key, err := d.Token()
		name, ok := key.(string)
		target := fields[name]
		if err != nil || !ok || target == nil {
			return false
		}
		delete(fields, name)
		var raw json.RawMessage
		if d.Decode(&raw) != nil || string(raw) == "null" || json.Unmarshal(raw, target) != nil {
			return false
		}
	}
	end, err := d.Token()
	return err == nil && end == json.Delim('}') && d.Decode(new(any)) == io.EOF
}

func setSession(c *gin.Context, raw string, secure bool) {
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(sessionCookie, raw, 7*24*3600, "/", "", secure, true)
}

type attempt struct {
	start time.Time
	count int
}

func authLimiter() gin.HandlerFunc {
	var mu sync.Mutex
	items := map[string]attempt{}
	return func(c *gin.Context) {
		mu.Lock()
		now := time.Now()
		for key, v := range items {
			if now.Sub(v.start) > time.Minute {
				delete(items, key)
			}
		}
		key := c.ClientIP()
		v := items[key]
		if v.start.IsZero() {
			v.start = now
		}
		v.count++
		items[key] = v
		mu.Unlock()
		if v.count > 30 {
			c.Header("Retry-After", "60")
			c.AbortWithStatusJSON(429, gin.H{"error": "请求过于频繁，请一分钟后再试"})
			return
		}
		c.Next()
	}
}
func requireBootstrapToken(token string) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Never fall back to an unprotected bootstrap, including local team mode.
		if len(token) < 32 {
			c.AbortWithStatusJSON(503, gin.H{"error": "请先在服务器配置至少 32 位的 COFLOW_BOOTSTRAP_TOKEN"})
			return
		}
		want := sha256.Sum256([]byte(token))
		got := sha256.Sum256([]byte(c.GetHeader("X-CoFlow-Setup-Token")))
		if subtle.ConstantTimeCompare(want[:], got[:]) != 1 {
			c.AbortWithStatusJSON(403, gin.H{"error": "初始化 token 无效"})
			return
		}
		c.Next()
	}
}

func registerIdentity(r *gin.Engine, cfg Config) {
	r.GET("/api/v1/auth/status", func(c *gin.Context) {
		if cfg.Demo {
			c.JSON(200, gin.H{"mode": "local-demo", "initialized": true})
			return
		}
		ready, err := cfg.Identity.Initialized(c.Request.Context())
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"mode": "team", "initialized": ready})
	})
	if cfg.Demo {
		return
	}
	s := cfg.Identity
	pub := r.Group("/api/v1/auth")
	pub.Use(authLimiter())
	pub.POST("/bootstrap/check", requireBootstrapToken(cfg.BootstrapToken), func(c *gin.Context) {
		ready, err := s.Initialized(c.Request.Context())
		if err != nil {
			fail(c, err)
			return
		}
		if ready {
			c.JSON(409, gin.H{"error": "工作空间已初始化"})
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	pub.POST("/bootstrap", requireBootstrapToken(cfg.BootstrapToken), func(c *gin.Context) {
		var v struct {
			Email    string `json:"email"`
			Name     string `json:"name"`
			Password string `json:"password"`
			TeamName string `json:"team_name"`
		}
		if !decode(c, &v) {
			return
		}
		raw, err := s.Bootstrap(c.Request.Context(), v.Email, v.Name, v.Password, v.TeamName)
		if err != nil {
			fail(c, err)
			return
		}
		setSession(c, raw, cfg.SecureCookies)
		c.JSON(201, gin.H{"ok": true})
	})
	pub.POST("/login", func(c *gin.Context) {
		var v struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if !decode(c, &v) {
			return
		}
		raw, err := s.Login(c.Request.Context(), v.Email, v.Password)
		if err != nil {
			fail(c, err)
			return
		}
		setSession(c, raw, cfg.SecureCookies)
		c.JSON(200, gin.H{"ok": true})
	})
	pub.POST("/invite-info", func(c *gin.Context) {
		var v struct {
			Token string `json:"token"`
		}
		if !decode(c, &v) {
			return
		}
		info, err := s.InviteInfo(c.Request.Context(), v.Token)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, info)
	})
	pub.POST("/accept-invite", func(c *gin.Context) {
		var v struct {
			Token    string `json:"token"`
			Name     string `json:"name"`
			Password string `json:"password"`
		}
		if !decode(c, &v) {
			return
		}
		uid := ""
		if raw, err := c.Cookie(sessionCookie); err == nil {
			p, err := s.Authenticate(c.Request.Context(), raw, false)
			if err == nil {
				uid = p.UserID
			}
		}
		raw, err := s.AcceptInvite(c.Request.Context(), v.Token, v.Name, v.Password, uid)
		if err != nil {
			fail(c, err)
			return
		}
		setSession(c, raw, cfg.SecureCookies)
		c.JSON(200, gin.H{"ok": true})
	})
	own := r.Group("/api/v1")
	own.Use(requirePrincipal(cfg), sessionOnly)
	own.PATCH("/auth/profile", func(c *gin.Context) {
		var in identity.ProfileInput
		if !decode(c, &in) {
			return
		}
		if err := s.UpdateProfile(c.Request.Context(), principal(c), in); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	own.POST("/auth/password", authLimiter(), func(c *gin.Context) {
		var in struct {
			Current string `json:"current_password"`
			Next    string `json:"new_password"`
		}
		if !decode(c, &in) {
			return
		}
		raw, _ := c.Cookie(sessionCookie)
		if err := s.ChangePassword(c.Request.Context(), principal(c), raw, in.Current, in.Next); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	own.GET("/auth/preferences", func(c *gin.Context) {
		v, err := s.Preferences(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	own.PATCH("/auth/preferences", func(c *gin.Context) {
		var v identity.PreferencesInput
		if !decode(c, &v) {
			return
		}
		if err := s.SetPreferences(c.Request.Context(), principal(c), v); err != nil {
			fail(c, err)
			return
		}
		saved, err := s.Preferences(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, saved)
	})
	own.POST("/teams", func(c *gin.Context) {
		var in struct {
			Name        string `json:"name"`
			DisplayName string `json:"display_name"`
		}
		if !decode(c, &in) {
			return
		}
		raw, _ := c.Cookie(sessionCookie)
		id, err := s.CreateWorkspace(c.Request.Context(), principal(c), raw, in.Name, in.DisplayName)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(201, gin.H{"id": id})
	})
	own.GET("/auth/me", func(c *gin.Context) {
		v, err := s.Me(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	own.POST("/auth/logout", func(c *gin.Context) {
		raw, _ := c.Cookie(sessionCookie)
		if err := s.Logout(c.Request.Context(), raw); err != nil {
			fail(c, err)
			return
		}
		c.SetSameSite(http.SameSiteLaxMode)
		c.SetCookie(sessionCookie, "", -1, "/", "", cfg.SecureCookies, true)
		c.JSON(200, gin.H{"ok": true})
	})
	own.POST("/auth/team", func(c *gin.Context) {
		var v struct {
			TeamID string `json:"team_id"`
		}
		if !decode(c, &v) {
			return
		}
		raw, _ := c.Cookie(sessionCookie)
		if err := s.SwitchTeam(c.Request.Context(), principal(c), raw, v.TeamID); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	own.GET("/invites", func(c *gin.Context) {
		v, err := s.ListInvites(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	own.POST("/invites", func(c *gin.Context) {
		var v struct {
			Email string `json:"email"`
		}
		if !decode(c, &v) {
			return
		}
		row, err := s.CreateInvite(c.Request.Context(), principal(c), v.Email)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(201, row)
	})
	own.DELETE("/invites/:id", func(c *gin.Context) {
		if err := s.RevokeInvite(c.Request.Context(), principal(c), c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	own.GET("/tokens", func(c *gin.Context) {
		rows, err := s.ListTokens(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"items": rows})
	})
	own.POST("/tokens", func(c *gin.Context) {
		var v struct {
			Name         string   `json:"name"`
			Scopes       []string `json:"scopes"`
			Days         int      `json:"expires_in_days"`
			NeverExpires bool     `json:"never_expires"`
		}
		if !decode(c, &v) {
			return
		}
		row, err := s.CreateToken(c.Request.Context(), principal(c), v.Name, v.Scopes, v.Days, v.NeverExpires)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(201, row)
	})
	own.PATCH("/tokens/:id", func(c *gin.Context) {
		var v tokenScopeEdit
		if !v.decode(http.MaxBytesReader(c.Writer, c.Request.Body, 128<<10)) {
			fail(c, identity.Invalid("无效的凭证权限"))
			return
		}
		id := c.Param("id")
		confirmed := v.confirmExpansion != nil && *v.confirmExpansion
		scopes, err := s.UpdateTokenScopes(c.Request.Context(), principal(c), id, v.expected, v.scopes, confirmed)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"id": id, "scopes": scopes})
	})
	own.DELETE("/tokens/:id", func(c *gin.Context) {
		if err := s.RevokeToken(c.Request.Context(), principal(c), c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	own.PATCH("/members/:id", func(c *gin.Context) {
		var v struct {
			Role string `json:"role"`
		}
		if !decode(c, &v) {
			return
		}
		if err := s.UpdateMemberRole(c.Request.Context(), principal(c), c.Param("id"), v.Role); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	own.DELETE("/members/:id", func(c *gin.Context) {
		if err := s.RemoveMember(c.Request.Context(), principal(c), c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
}
