package httpapi

import (
	"coflow/api/internal/assistant"
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/gin-gonic/gin"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Only model turns get a longer write deadline. The regular server limit
// is 30s; leave five seconds to deliver the result or a timeout response.
const assistantTurnTimeout = 55 * time.Second

func assistantTurnContext(c *gin.Context) (context.Context, context.CancelFunc) {
	now := time.Now()
	_ = http.NewResponseController(c.Writer).SetWriteDeadline(now.Add(assistantTurnTimeout + 5*time.Second))
	return context.WithDeadline(c.Request.Context(), now.Add(assistantTurnTimeout))
}

func assistantTurnError(ctx context.Context, err error) error {
	if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
		return &identity.Error{Status: 504, Message: "本轮处理超时，请缩小范围或重试同一请求"}
	}
	return err
}

func registerAssistant(r *gin.RouterGroup, cfg Config, ws *workspace.Service, repo store.Repository) {
	aiLimit := assistantLimiter()
	g := r.Group("/api/v1/assistant", sessionOnly)
	s := &assistant.Service{Slots: make(chan struct{}, 3), Identity: cfg.Identity, Pool: cfg.Identity.Pool, Workspace: ws, Repo: repo, Key: cfg.AIEncryptionKey, Client: cfg.AIClient}
	session := func(c *gin.Context) string {
		c.Header("Cache-Control", "private, no-store")
		raw, _ := c.Cookie(sessionCookie)
		return identity.Hash(raw)
	}
	g.POST("/runs", aiLimit, func(c *gin.Context) {
		var in assistant.TaskInput
		if !decode(c, &in) {
			return
		}
		v, err := s.SubmitTask(c.Request.Context(), principal(c), session(c), in)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(202, v)
	})
	g.GET("/runs", func(c *gin.Context) {
		v, err := s.Tasks(c.Request.Context(), principal(c), session(c), "")
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	g.GET("/runs/:id", func(c *gin.Context) {
		v, err := s.Task(c.Request.Context(), principal(c), session(c), c.Param("id"))
		if err == nil && c.Query("pending") == "1" {
			err = s.AttachPending(c.Request.Context(), principal(c), session(c), &v)
		}
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	control := func(action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			v, err := s.ControlTask(c.Request.Context(), principal(c), session(c), c.Param("id"), action)
			if err != nil {
				fail(c, err)
				return
			}
			c.JSON(200, v)
		}
	}
	g.POST("/runs/:id/stop", control("stop"))
	g.POST("/runs/:id/resume", aiLimit, control("resume"))
	g.GET("/behavior", func(c *gin.Context) {
		v, err := s.Behavior(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	g.PATCH("/behavior", func(c *gin.Context) {
		var v assistant.Behavior
		if !decode(c, &v) {
			return
		}
		out, err := s.SaveBehavior(c.Request.Context(), principal(c), v)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, out)
	})
	g.GET("/conversations/:id/share", func(c *gin.Context) {
		id, err := s.ConversationShareID(c.Request.Context(), principal(c), c.Param("id"))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"id": id})
	})
	g.POST("/conversations/:id/share", func(c *gin.Context) {
		var in struct {
			Revision int `json:"revision"`
		}
		if !decode(c, &in) {
			return
		}
		v, err := s.ShareConversation(c.Request.Context(), principal(c), c.Param("id"), in.Revision)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(201, v)
	})
	g.DELETE("/conversations/:id/share", func(c *gin.Context) {
		if err := s.RevokeConversationShare(c.Request.Context(), principal(c), c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.GET("/shares/:id", func(c *gin.Context) {
		v, err := s.SharedConversation(c.Request.Context(), principal(c), c.Param("id"))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	g.GET("/context-plan", func(c *gin.Context) {
		offset, err := strconv.Atoi(c.DefaultQuery("offset", "0"))
		if err != nil {
			fail(c, identity.Invalid("AI 操作范围无效"))
			return
		}
		limit, err := strconv.Atoi(c.DefaultQuery("limit", "10"))
		if err != nil || limit < 1 || limit > 100 {
			fail(c, identity.Invalid("AI 操作范围无效"))
			return
		}
		f := workspace.ContextFilter{Project: c.Query("project"), Domain: c.Query("domain"), Member: c.Query("member"), Offset: offset, Limit: limit, Kind: c.Query("kind"), State: c.Query("coverage"), Q: c.Query("q")}
		plan, err := ws.ContextExtractionPlan(c.Request.Context(), principal(c), f, c.Query("mode"), c.Query("from"), c.Query("to"), c.Query("timezone"))
		if err != nil {
			fail(c, err)
			return
		}
		c.Header("Cache-Control", "private, no-store")
		c.JSON(200, plan)
	})
	g.POST("/context-auto", aiLimit, func(c *gin.Context) {
		var in assistant.ContextAutoInput
		if !decode(c, &in) {
			return
		}
		ctx, cancel := assistantTurnContext(c)
		defer cancel()
		result, e := s.AutoContext(ctx, principal(c), in)
		if e != nil {
			fail(c, assistantTurnError(ctx, e))
			return
		}
		c.JSON(200, result)
	})
	g.GET("/web-configs", func(c *gin.Context) {
		items, e := s.WebConfigs(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": items, "configured": cfg.AIEncryptionKey != ""})
	})
	g.POST("/web-configs/verify", aiLimit, func(c *gin.Context) {
		var in assistant.WebConfigInput
		if !decode(c, &in) {
			return
		}
		v, e := s.VerifyWebConfig(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	saveWeb := func(c *gin.Context) {
		var in assistant.WebConfigInput
		if !decode(c, &in) {
			return
		}
		v, e := s.SaveWebConfig(c.Request.Context(), principal(c), c.Param("id"), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	}
	g.POST("/web-configs", saveWeb)
	g.PUT("/web-configs/:id", saveWeb)
	g.DELETE("/web-configs/:id", func(c *gin.Context) {
		var in struct {
			Revision int `json:"expected_revision"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.DeleteWebConfig(c.Request.Context(), principal(c), c.Param("id"), in.Revision); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.POST("/models", aiLimit, func(c *gin.Context) {
		var in assistant.ModelsInput
		if !decode(c, &in) {
			return
		}
		v, e := s.Models(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	registerActivityDigest(g, s, aiLimit)
	if cfg.AIWorkerContext != nil {
		go s.RunDigestWorker(cfg.AIWorkerContext)
		go s.RunTasks(cfg.AIWorkerContext)
		go s.RunScheduler(cfg.AIWorkerContext)
	}
	g.GET("/jobs", func(c *gin.Context) {
		v, e := s.Jobs(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	g.GET("/jobs/preview", func(c *gin.Context) {
		var days []int
		for _, value := range strings.Split(c.Query("weekdays"), ",") {
			d, e := strconv.Atoi(value)
			if e != nil {
				fail(c, identity.Invalid("工作日无效"))
				return
			}
			days = append(days, d)
		}
		v, e := assistant.NextRun(time.Now(), c.Query("timezone"), c.Query("local_time"), days)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"next_run_at": v})
	})
	g.POST("/jobs", func(c *gin.Context) {
		var in assistant.Job
		if !decode(c, &in) {
			return
		}
		v, e := s.SaveJob(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.PATCH("/jobs/:id", func(c *gin.Context) {
		var in struct {
			Revision int `json:"expected_revision"`
		}
		if !decode(c, &in) {
			return
		}
		v, e := s.PauseJob(c.Request.Context(), principal(c), c.Param("id"), in.Revision)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.GET("/jobs/:id/runs", func(c *gin.Context) {
		v, e := s.JobRuns(c.Request.Context(), principal(c), c.Param("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	registerMCPOAuth(g, s, session)
	g.GET("/mcp", func(c *gin.Context) {
		v, e := s.MCPConnections(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	g.POST("/mcp", func(c *gin.Context) {
		var in assistant.MCPConnection
		if !decode(c, &in) {
			return
		}
		v, e := s.SaveMCP(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.POST("/mcp/:id/verify", aiLimit, func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 24*time.Second)
		defer cancel()
		v, e := s.VerifyMCP(ctx, principal(c), c.Param("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.POST("/mcp/:id/approve", func(c *gin.Context) {
		var in struct {
			Revision int      `json:"expected_revision"`
			Names    []string `json:"tools"`
		}
		if !decode(c, &in) {
			return
		}
		v, e := s.ApproveMCP(c.Request.Context(), principal(c), c.Param("id"), in.Revision, in.Names)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.GET("/configs", func(c *gin.Context) {
		v, e := s.Configs(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		selected, e := s.Preference(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v, "configured": cfg.AIEncryptionKey != "", "selected_config_id": selected})
	})
	save := func(c *gin.Context) {
		var in assistant.ConfigInput
		if !decode(c, &in) {
			return
		}
		v, e := s.SaveConfig(c.Request.Context(), principal(c), c.Param("id"), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	}
	g.POST("/configs/verify", aiLimit, func(c *gin.Context) {
		var in assistant.ConfigInput
		if !decode(c, &in) {
			return
		}
		v, e := s.VerifyConfigDraft(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.POST("/configs", save)
	g.PUT("/configs/:id", save)
	g.GET("/configs/:id/budget", func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		v, err := s.TeamBudget(c.Request.Context(), principal(c), c.Param("id"))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	g.PUT("/configs/:id/budget", func(c *gin.Context) {
		var in assistant.BudgetInput
		if !decode(c, &in) {
			return
		}
		v, err := s.SaveTeamBudget(c.Request.Context(), principal(c), c.Param("id"), in)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	g.DELETE("/configs/:id", func(c *gin.Context) {
		var in struct {
			Revision int `json:"expected_revision"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.DeleteConfig(c.Request.Context(), principal(c), c.Param("id"), in.Revision); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.POST("/configs/:id/verify", aiLimit, func(c *gin.Context) {
		v, e := s.VerifyConfig(c.Request.Context(), principal(c), c.Param("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.POST("/conversations", aiLimit, func(c *gin.Context) {
		var in assistant.ChatInput
		if !decode(c, &in) {
			return
		}
		v, e := s.BeginConversation(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.GET("/conversations", func(c *gin.Context) {
		limit, _ := strconv.Atoi(c.Query("limit"))
		v, e := s.History(c.Request.Context(), principal(c), assistant.HistoryQuery{Q: c.Query("q"), State: c.Query("state"), Cursor: c.Query("cursor"), Limit: limit})
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.GET("/conversations/:id", func(c *gin.Context) {
		v, e := s.SessionConversation(c.Request.Context(), principal(c), session(c), c.Param("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.PATCH("/conversations/:id", func(c *gin.Context) {
		var in struct {
			Action   string `json:"action"`
			Title    string `json:"title"`
			Revision int    `json:"expected_revision"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.ChangeConversation(c.Request.Context(), principal(c), c.Param("id"), in.Action, in.Title, in.Revision); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.GET("/templates", func(c *gin.Context) {
		v, e := s.Templates(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	g.POST("/templates", func(c *gin.Context) {
		var in assistant.Template
		if !decode(c, &in) {
			return
		}
		v, e := s.SaveTemplate(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.PATCH("/preference", func(c *gin.Context) {
		var in struct {
			ID string `json:"config_id"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.SelectConfig(c.Request.Context(), principal(c), in.ID); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.PATCH("/actions/:id", func(c *gin.Context) {
		var in struct {
			Title string `json:"title"`
			Body  string `json:"body"`
		}
		if !decode(c, &in) {
			return
		}
		v, e := s.EditDraft(c.Request.Context(), principal(c), c.Param("id"), in.Title, in.Body)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.POST("/chat", aiLimit, func(c *gin.Context) {
		var in assistant.ChatInput
		if !decode(c, &in) {
			return
		}
		ctx, cancel := assistantTurnContext(c)
		defer cancel()
		started := time.Now()
		// A tracked CLI review uses the final HTTP status for its receipt.
		// SSE would commit 200 at "start", before the provider can fail.
		streaming := c.GetHeader("X-CoFlow-CLI-Request") == "" && strings.Contains(c.GetHeader("Accept"), "text/event-stream")
		emit := func(kind string, value any) {
			raw, _ := json.Marshal(value)
			if _, err := fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", kind, raw); err != nil {
				cancel()
				return
			}
			c.Writer.Flush()
		}
		if streaming {
			c.Header("Content-Type", "text/event-stream")
			c.Header("Cache-Control", "no-store")
			c.Header("X-Accel-Buffering", "no")
			emit("start", gin.H{})
			if c.GetHeader("X-CoFlow-Progress-Only") != "1" {
				in.OnDelta = func(delta string) { emit("delta", gin.H{"text": delta}) }
			}
		}
		phase, round, retries := "start", 0, 0
		in.OnProgress = func(event assistant.RunEvent) {
			stage, count := event.Phase, event.Count
			phase = stage
			switch stage {
			case "model", "summary":
				round = count
			case "retry":
				retries = count
			}
			if streaming {
				emit("progress", event)
			}
		}
		v, e := s.Chat(ctx, principal(c), in)
		if e != nil {
			e = assistantTurnError(ctx, e)
			status := 500
			var ie *identity.Error
			if errors.As(e, &ie) {
				status = ie.Status
			}
			if errors.Is(ctx.Err(), context.Canceled) {
				status = 499
			}
			// Fixed phase names and counts only. Never log user input or upstream errors.
			log.Printf("assistant chat failed stage=%s round=%d retries=%d status=%d elapsed_ms=%d", phase, round, retries, status, time.Since(started).Milliseconds())
		}
		if streaming {
			if e != nil {
				message := "模型流已中断，请重试同一请求"
				var ie *identity.Error
				if errors.As(e, &ie) {
					message = ie.Message
				}
				emit("error", gin.H{"error": message})
			} else {
				emit("done", v)
			}
			return
		}
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	g.GET("/approvals", func(c *gin.Context) {
		items, err := s.Approvals(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"items": items})
	})
	g.DELETE("/approvals", func(c *gin.Context) {
		var in assistant.Approval
		if !decode(c, &in) {
			return
		}
		if err := s.RevokeApproval(c.Request.Context(), principal(c), in); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.POST("/actions/:id", func(c *gin.Context) {
		var in struct {
			Decision string `json:"decision"`
		}
		if !decode(c, &in) {
			return
		}
		v, e := s.Confirm(c.Request.Context(), principal(c), c.Param("id"), in.Decision)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
}

func assistantLimiter() gin.HandlerFunc {
	var mu sync.Mutex
	items := map[string]attempt{}
	return func(c *gin.Context) {
		p := principal(c)
		key := p.TeamID + ":" + p.UserID
		now := time.Now()
		mu.Lock()
		for k, v := range items {
			if now.Sub(v.start) > time.Minute {
				delete(items, k)
			}
		}
		v := items[key]
		if v.start.IsZero() {
			v.start = now
		}
		v.count++
		items[key] = v
		mu.Unlock()
		if v.count > 10 {
			c.Header("Retry-After", "60")
			c.AbortWithStatusJSON(429, gin.H{"error": "模型请求过于频繁，请一分钟后再试"})
			return
		}
		c.Next()
	}
}
