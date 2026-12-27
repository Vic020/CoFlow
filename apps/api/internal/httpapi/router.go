package httpapi

import (
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/version"
	"coflow/api/internal/workspace"
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

func New(repo store.Repository) *gin.Engine { return NewWithConfig(repo, Config{Demo: true}) }

func NewWithConfig(repo store.Repository, cfg Config) *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	_ = r.SetTrustedProxies(nil)
	r.Use(gin.Recovery())
	r.Use(func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Cache-Control", "no-store")
		c.Header("Referrer-Policy", "no-referrer")
		if c.Request.Method != "GET" && c.Request.Method != "HEAD" {
			oauthForm := (c.Request.URL.Path == "/api/v1/oauth/device" || c.Request.URL.Path == "/api/v1/oauth/token") && cliOAuthForm(c)
			if !oauthForm && !strings.HasPrefix(c.GetHeader("Content-Type"), "application/json") {
				c.AbortWithStatusJSON(415, gin.H{"error": "写入请求需使用 application/json"})
				return
			}
			origin := c.GetHeader("Origin")
			if origin != "" {
				u, err := url.Parse(origin)
				if err != nil || u.Host != c.Request.Host && origin != frontendOrigin() {
					c.AbortWithStatusJSON(403, gin.H{"error": "不允许跨站写入"})
					return
				}
			}
		}
		c.Next()
	})
	r.GET("/api/v1/health", func(c *gin.Context) {
		c.JSON(200, gin.H{"status": "ok", "mode": map[bool]string{true: "local-demo", false: "team"}[cfg.Demo], "version": version.Current})
	})
	registerIdentity(r, cfg)
	registerCLIDevice(r, cfg)
	protected := r.Group("")
	protected.Use(requirePrincipal(cfg))
	var ws *workspace.Service
	if !cfg.Demo {
		ws = &workspace.Service{Pool: cfg.Identity.Pool}
		registerWorkspace(protected, ws)
		registerCLIRequests(protected, cfg.Identity)
		registerTodos(protected, ws)
		registerAgent(protected, ws, repo)
		registerAssistant(protected, cfg, ws, repo)
	}
	if cfg.Demo {
		ws = &workspace.Service{TodoDemo: &workspace.TodoMemory{}}
		registerTodos(protected, ws)
	}
	registerCalendar(protected, ws, repo)
	registerKnowledge(protected, ws, repo)
	registerStatistics(protected, ws)
	protected.GET("/api/v1/meta", func(c *gin.Context) {
		if !principal(c).Can("reports:read") && !principal(c).Can("todos:read") && !principal(c).Can("calendar:read") && !principal(c).Can("context:read") && !principal(c).Can("milestones:read") {
			fail(c, identity.Denied("需要读取权限"))
			c.Abort()
			return
		}
		c.Next()
	}, func(c *gin.Context) {
		if cfg.Demo {
			c.JSON(200, gin.H{"agent_capabilities": []string{"todo-review-v1", "todo-blockers-v1", "delegations-v1", "knowledge-v1", "context-wiki-v1", "context-graph-v1", "context-explore-v1", "context-auto-v1"}, "members": store.Members, "projects": store.Projects, "domains": store.Domains, "current_user": "chen", "role": "admin", "mode": "local-demo", "timezone": "Asia/Shanghai", "team": gin.H{"id": "demo", "name": "共创团队"}})
			return
		}
		p := principal(c)
		if p.LimitedGrant() {
			c.JSON(200, gin.H{"mode": "team", "current_user": p.UserID, "role": p.Role, "team": gin.H{"id": p.TeamID},
				"grant_id": p.GrantID, "project_id": p.GrantProject, "todo_id": p.GrantTodo, "scopes": p.Scopes})
			return
		}
		v, err := cfg.Identity.Metadata(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		catalog, err := ws.Catalog(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		projects := []store.Project{}
		domains := []string{}
		for _, item := range catalog {
			if item.State == "merged" {
				continue
			}
			if item.Kind == "project" {
				projects = append(projects, store.Project{ID: item.ID, Name: item.Name, Domains: []string{}, Status: item.State})
			} else {
				domains = append(domains, item.Name)
			}
		}
		v["projects"] = projects
		v["domains"] = domains
		v["catalog"] = catalog
		if p.Kind == "token" {
			v["scopes"] = p.Scopes
			v["grant_id"] = p.GrantID
		}
		capabilities := []string{"milestones-v1", "activity-v1", "cli-requests-v1", "ai-review-v1", "changes-v1", "context-v1", "todo-review-v1", "todo-blockers-v1", "delegations-v1", "knowledge-v1", "context-wiki-v1", "context-graph-v1", "context-explore-v1", "context-auto-v1"}
		if p.PersonalToken() {
			v["token_id"] = p.TokenID
			capabilities = append(capabilities, "token-permissions-v1")
		}
		v["agent_capabilities"] = capabilities
		c.JSON(200, v)
	})
	protected.GET("/api/v1/reports", requireScope("reports:read"), func(c *gin.Context) {
		rows, err := repo.List(c.Request.Context(), principal(c).TeamID)
		if err != nil {
			fail(c, err)
			return
		}
		todoMap, err := ws.ReportTodoMap(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		out := []store.Report{}
		for _, v := range rows {
			if p := c.Query("project"); p != "" && v.ProjectID != p {
				continue
			}
			if p := c.Query("domain"); p != "" && v.Domain != p && !contains(v.Domains, p) {
				continue
			}
			if p := c.Query("member"); p != "" && v.AuthorID != p {
				continue
			}
			if p := c.Query("agent"); p != "" && v.Agent != p {
				continue
			}
			v.TodoIDs = todoMap[v.ID]
			out = append(out, v)
		}
		c.JSON(200, gin.H{"items": out})
	})
	protected.GET("/api/v1/reports/:id", requireScope("reports:read"), func(c *gin.Context) {
		rows, err := repo.List(c.Request.Context(), principal(c).TeamID)
		if err != nil {
			fail(c, err)
			return
		}
		for _, r := range rows {
			if r.ID == c.Param("id") {
				if ws != nil {
					r.TodoIDs, err = ws.ReportTodoIDs(c.Request.Context(), principal(c), r.ID)
					if err != nil {
						fail(c, err)
						return
					}
				}
				c.JSON(200, r)
				return
			}
		}
		fail(c, store.ErrNotFound)
	})
	// A separate route keeps older servers from silently ignoring a write condition.
	const conditionalReportsPath = "/api/v1/reports/conditional"
	submitReport := func(c *gin.Context) {
		var input reportSubmission
		if !decode(c, &input) {
			return
		}
		v, ok := input.checked(c.FullPath() == conditionalReportsPath)
		if !ok {
			c.JSON(400, gin.H{"error": "条件上报需要 source_id，并且只提供 expected_updated_at 或 create_only: true 中的一项"})
			return
		}
		normalize(&v)
		if err := validateFor(c, cfg, v); err != "" {
			c.JSON(400, gin.H{"error": err})
			return
		}
		now := time.Now().UTC()
		v.ID = store.ID()
		v.TeamID = principal(c).TeamID
		v.AuthorID = principal(c).UserID
		v.CreatedAt = now
		v.UpdatedAt = now
		var row store.Report
		var err error
		if cfg.Demo {
			row, err = ws.SaveDemoReport(c.Request.Context(), principal(c), repo, v)
		} else {
			row, err = ws.SaveReport(c.Request.Context(), principal(c), v)
		}
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, row)
	}
	protected.POST("/api/v1/reports", requireScope("reports:write"), submitReport)
	protected.POST(conditionalReportsPath, requireScope("reports:write"), submitReport)
	protected.PUT("/api/v1/reports/:id", requireScope("reports:write"), func(c *gin.Context) {
		if !cfg.Demo && principal(c).Kind != "session" {
			fail(c, identity.Denied("编辑简报需要网页登录"))
			return
		}
		var input struct {
			store.Report
			ExpectedUpdatedAt time.Time `json:"expected_updated_at"`
		}
		if !decode(c, &input) {
			return
		}
		normalize(&input.Report)
		if msg := validateFor(c, cfg, input.Report); msg != "" {
			c.JSON(400, gin.H{"error": msg})
			return
		}
		var row store.Report
		var err error
		if cfg.Demo {
			row, err = repo.Get(c.Request.Context(), principal(c).TeamID, c.Param("id"))
			if err == nil && row.AuthorID != principal(c).UserID {
				err = store.ErrForbidden
			}
			if err == nil && (input.ExpectedUpdatedAt.IsZero() || !row.UpdatedAt.Equal(input.ExpectedUpdatedAt)) {
				err = &identity.Error{Status: 409, Message: "简报已有新进展，请重新打开后编辑"}
			}
			if err == nil {
				row.Condition.ExpectedUpdatedAt = &input.ExpectedUpdatedAt
				row.Title = input.Title
				row.Body = input.Body
				row.Status = input.Status
				row.Links = input.Links
				row.Mentions = input.Mentions
				row.ProjectID = input.ProjectID
				row.Domain = input.Domain
				row.Domains = input.Domains
				row.UpdatedAt = time.Now().UTC()
				row.TodoIDs = input.TodoIDs
				row.TodoMoves = input.TodoMoves
				row.OperationID = input.OperationID
				row, err = ws.SaveDemoReport(c.Request.Context(), principal(c), repo, row)
			}
		} else {
			row, err = ws.EditReport(c.Request.Context(), principal(c), c.Param("id"), input.Report, input.ExpectedUpdatedAt)
		}
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, row)
	})
	protected.PATCH("/api/v1/reports/:id", requireScope("reports:write"), func(c *gin.Context) {
		v, err := repo.Get(c.Request.Context(), principal(c).TeamID, c.Param("id"))
		if err != nil {
			fail(c, err)
			return
		}
		if v.AuthorID != principal(c).UserID && (cfg.Demo || principal(c).Role != "admin" || principal(c).Kind == "token") {
			fail(c, store.ErrForbidden)
			return
		}
		var input struct {
			Status string `json:"status"`
		}
		if !decode(c, &input) {
			return
		}
		v.Status = input.Status
		if err := validateFor(c, cfg, v); err != "" {
			c.JSON(400, gin.H{"error": err})
			return
		}
		previousUpdate := v.UpdatedAt
		v.UpdatedAt = time.Now().UTC()
		if cfg.Demo {
			v.Condition.ExpectedUpdatedAt = &previousUpdate
			v, err = repo.Save(c.Request.Context(), v)
		} else {
			v, err = ws.Status(c.Request.Context(), principal(c), v.ID, v.Status)
		}
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	protected.POST("/api/v1/reports/:id/comments", requireScope("comments:write"), func(c *gin.Context) {
		var input struct {
			Body     string   `json:"body"`
			Mentions []string `json:"mentions"`
			ParentID string   `json:"parent_id"`
		}
		if !decode(c, &input) {
			return
		}
		input.Body = strings.TrimSpace(input.Body)
		if len(input.Body) == 0 || len(input.Body) > 12000 {
			c.JSON(400, gin.H{"error": "评论需为 1–12000 字节"})
			return
		}
		comment := store.Comment{ParentID: input.ParentID, ID: store.ID(), ReportID: c.Param("id"), AuthorID: principal(c).UserID, Body: input.Body, CreatedAt: time.Now().UTC()}
		var v store.Comment
		var err error
		if len(input.Mentions) > 50 {
			c.JSON(400, gin.H{"error": "关注成员过多"})
			return
		}
		if cfg.Demo {
			v, err = repo.Comment(c.Request.Context(), principal(c).TeamID, comment)
		} else {
			v, err = ws.Comment(c.Request.Context(), principal(c), comment, input.Mentions)
		}
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(201, v)
	})
	return r
}
func decode(c *gin.Context, v any) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 128<<10)
	d := json.NewDecoder(c.Request.Body)
	if err := d.Decode(v); err != nil {
		c.JSON(400, gin.H{"error": "请求必须是有效 JSON，且小于 128 KB"})
		return false
	}
	return true
}

// Raw fields distinguish absence from an explicit null or false. Invalid
// conditions must never become unconditional writes, including on the old path.
type reportSubmission struct {
	store.Report
	Expected   json.RawMessage `json:"expected_updated_at"`
	CreateOnly json.RawMessage `json:"create_only"`
}

func (s reportSubmission) checked(required bool) (store.Report, bool) {
	if s.Expected == nil && s.CreateOnly == nil {
		return s.Report, !required
	}
	if strings.TrimSpace(s.SourceID) == "" || (s.Expected != nil && s.CreateOnly != nil) {
		return store.Report{}, false
	}
	if s.Expected != nil {
		var t time.Time
		if json.Unmarshal(s.Expected, &t) != nil || t.IsZero() {
			return store.Report{}, false
		}
		s.Condition.ExpectedUpdatedAt = &t
	} else if json.Unmarshal(s.CreateOnly, &s.Condition.CreateOnly) != nil || !s.Condition.CreateOnly {
		return store.Report{}, false
	}
	return s.Report, true
}

func normalize(v *store.Report) {
	v.Title = strings.TrimSpace(v.Title)
	v.Body = strings.TrimSpace(v.Body)
	if v.SourceID == "" {
		v.SourceID = store.ID()
	}
	if v.Status == "" {
		v.Status = "progress"
	}
	if v.Links == nil {
		v.Links = []store.Link{}
	}
	if v.Mentions == nil {
		v.Mentions = []string{}
	}
}
func validate(v store.Report) string {
	return validateWith(v, store.Projects, store.Domains, store.Members)
}
func validateFor(c *gin.Context, cfg Config, v store.Report) string {
	if cfg.Demo {
		return validate(v)
	}
	data, err := cfg.Identity.Metadata(c.Request.Context(), principal(c))
	if err != nil {
		return "无法读取团队分类，请重试"
	}
	v.ProjectID = ""
	v.Domain = "" // Team taxonomy is resolved transactionally when saving.
	return validateWith(v, data["projects"].([]store.Project), data["domains"].([]string), data["members"].([]store.Member))
}
func validateWith(v store.Report, projects []store.Project, domains []string, members []store.Member) string {
	if v.Title == "" || len(v.Title) > 600 {
		return "请填写简报标题（最多 600 字节）"
	}
	if len(v.Body) > 60000 || len(v.SourceID) > 200 || len(v.Agent) > 100 || len(v.Model) > 100 {
		return "简报内容或来源字段过长"
	}
	switch v.Status {
	case "progress", "review", "blocked", "delivered", "resolved":
	default:
		return "无效的进展状态"
	}
	if v.ProjectID != "" {
		ok := false
		for _, p := range projects {
			if p.ID == v.ProjectID {
				ok = true
			}
		}
		if !ok {
			return "项目不存在"
		}
	}
	if v.Domain != "" {
		ok := false
		for _, d := range domains {
			if d == v.Domain {
				ok = true
			}
		}
		if !ok {
			return "请选择已有领域"
		}
	}
	if len(v.Links) > 20 {
		return "最多添加 20 个链接"
	}
	for _, l := range v.Links {
		u, err := url.Parse(l.URL)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
			return "交付链接必须是有效的 HTTP 或 HTTPS 地址"
		}
	}
	for _, id := range v.Mentions {
		ok := false
		for _, m := range members {
			if m.ID == id {
				ok = true
			}
		}
		if !ok {
			return "关注成员不存在"
		}
	}
	return ""
}
func fail(c *gin.Context, err error) {
	var authErr *identity.Error
	if errors.As(err, &authErr) {
		c.JSON(authErr.Status, gin.H{"error": authErr.Message})
		return
	}
	if errors.Is(err, store.ErrReportConflict) {
		c.JSON(409, gin.H{"error": "简报已变更或与预期不符，请重新读取后核对"})
		return
	}
	if errors.Is(err, store.ErrNotFound) {
		c.JSON(404, gin.H{"error": "记录不存在"})
		return
	}
	if errors.Is(err, store.ErrForbidden) {
		c.JSON(403, gin.H{"error": "只能修改自己的上报"})
		return
	}
	log.Printf("repository error: %v", err)
	c.JSON(500, gin.H{"error": "保存失败，请稍后重试"})
}

func frontendOrigin() string {
	if origin := os.Getenv("COFLOW_WEB_ORIGIN"); origin != "" {
		return strings.TrimRight(origin, "/")
	}
	return "http://127.0.0.1:3000"
}

func contains(values []string, value string) bool {
	for _, v := range values {
		if v == value {
			return true
		}
	}
	return false
}
