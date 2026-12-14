package httpapi

import (
	"coflow/api/internal/identity"
	"coflow/api/internal/workspace"
	"github.com/gin-gonic/gin"
	"strconv"
	"time"
)

func webMember(c *gin.Context) {
	if principal(c).Kind != "session" {
		fail(c, identity.Denied("此操作需要网页登录"))
		c.Abort()
		return
	}
	c.Next()
}
func registerWorkspace(r *gin.RouterGroup, s *workspace.Service) {
	r.GET("/api/v1/reports/trash", webMember, func(c *gin.Context) {
		v, e := s.Trash(c.Request.Context(), principal(c), "")
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	r.GET("/api/v1/reports/:id/comments/trash", webMember, func(c *gin.Context) {
		v, e := s.Trash(c.Request.Context(), principal(c), c.Param("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	for _, comment := range []bool{false, true} {
		route := "/api/v1/reports/:id"
		if comment {
			route += "/comments/:comment"
		}
		handler := func(restore bool) gin.HandlerFunc {
			return func(c *gin.Context) {
				var input struct {
					Expected time.Time `json:"expected_updated_at"`
				}
				if !restore && !comment && !decode(c, &input) {
					return
				}
				target := ""
				if comment {
					target = c.Param("comment")
				}
				if e := s.DeleteOrRestore(c.Request.Context(), principal(c), c.Param("id"), target, restore, input.Expected); e != nil {
					fail(c, e)
					return
				}
				c.JSON(200, gin.H{"ok": true})
			}
		}
		r.DELETE(route, webMember, handler(false))
		r.POST(route+"/restore", webMember, handler(true))
	}

	r.GET("/api/v1/catalog", requireScope("reports:read"), func(c *gin.Context) {
		v, e := s.Catalog(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	r.POST("/api/v1/catalog/:kind", webMember, func(c *gin.Context) {
		var in workspace.Category
		if !decode(c, &in) {
			return
		}
		v, e := s.ChangeCategory(c.Request.Context(), principal(c), c.Param("kind"), "", in, "")
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(201, v)
	})
	r.PUT("/api/v1/catalog/:kind/order", webMember, func(c *gin.Context) {
		var in struct {
			IDs []string `json:"ids"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.ReorderCatalog(c.Request.Context(), principal(c), c.Param("kind"), in.IDs); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	r.PATCH("/api/v1/catalog/:kind/:id", webMember, func(c *gin.Context) {
		var in workspace.Category
		if !decode(c, &in) {
			return
		}
		v, e := s.ChangeCategory(c.Request.Context(), principal(c), c.Param("kind"), c.Param("id"), in, "")
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	r.POST("/api/v1/catalog/:kind/:id/merge", webMember, func(c *gin.Context) {
		var in struct {
			Target string `json:"target_id"`
		}
		if !decode(c, &in) {
			return
		}
		if in.Target == "" {
			fail(c, identity.Invalid("请选择合并目标"))
			return
		}
		v, e := s.ChangeCategory(c.Request.Context(), principal(c), c.Param("kind"), c.Param("id"), workspace.Category{}, in.Target)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	r.PATCH("/api/v1/reports/:id/classification", webMember, func(c *gin.Context) {
		var in struct {
			Project string   `json:"project_id"`
			Domains []string `json:"domains"`
		}
		if !decode(c, &in) {
			return
		}
		v, e := s.Classify(c.Request.Context(), principal(c), c.Param("id"), in.Project, in.Domains)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	r.GET("/api/v1/reports/:id/history", requireScope("reports:read"), func(c *gin.Context) {
		v, e := s.History(c.Request.Context(), principal(c), c.Param("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	r.GET("/api/v1/collaborations", requireScope("reports:read"), func(c *gin.Context) {
		v, e := s.Collaborations(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	r.POST("/api/v1/collaborations", requireScope("comments:write"), func(c *gin.Context) {
		var in workspace.Collaboration
		if !decode(c, &in) {
			return
		}
		v, e := s.CreateCollaboration(c.Request.Context(), principal(c), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(201, v)
	})
	r.PATCH("/api/v1/collaborations/:id", requireScope("comments:write"), func(c *gin.Context) {
		var in struct {
			Status string `json:"status"`
			Body   string `json:"body"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.UpdateCollaboration(c.Request.Context(), principal(c), c.Param("id"), in.Status, in.Body); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	r.GET("/api/v1/activity", requireScope("activity:read"), func(c *gin.Context) {
		view := c.DefaultQuery("view", "recent")
		if view != "recent" && view != "starred" && view != "mine" {
			fail(c, identity.Invalid("请选择有效的动态筛选"))
			return
		}
		limit, err := strconv.Atoi(c.DefaultQuery("limit", "200"))
		if err != nil || limit < 1 || limit > 200 {
			fail(c, identity.Invalid("无效的动态分页"))
			return
		}
		page, err := s.ActivityPage(c.Request.Context(), principal(c), view, c.Query("project"), c.Query("cursor"), limit)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, page)
	})
	r.GET("/api/v1/activity/follows", requireScope("activity:read"), func(c *gin.Context) {
		items, err := s.ActivityFollows(c.Request.Context(), principal(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"items": items})
	})
	r.PUT("/api/v1/activity/follows/:kind/:id", requireScope("activity:write"), func(c *gin.Context) {
		var in struct {
			Following *bool `json:"following"`
		}
		if !decode(c, &in) {
			return
		}
		if in.Following == nil {
			fail(c, identity.Invalid("请选择要星标的项目、成员或简报"))
			return
		}
		if err := s.SetActivityFollow(c.Request.Context(), principal(c), c.Param("kind"), c.Param("id"), *in.Following); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"following": *in.Following})
	})
	r.GET("/api/v1/notifications", requireScope("activity:read"), func(c *gin.Context) {
		limit, err := strconv.Atoi(c.DefaultQuery("limit", "200"))
		if err != nil {
			fail(c, identity.Invalid("无效的收件箱筛选或分页"))
			return
		}
		v, e := s.Inbox(c.Request.Context(), principal(c), c.DefaultQuery("view", "all"), c.Query("cursor"), limit)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	r.POST("/api/v1/notifications/read", requireScope("activity:write"), func(c *gin.Context) {
		var in struct {
			ID string `json:"id"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.ReadNotification(c.Request.Context(), principal(c), in.ID); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	r.GET("/api/v1/todos/:id/follow", webMember, func(c *gin.Context) {
		following, err := s.FollowsTodo(c.Request.Context(), principal(c), c.Param("id"))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"following": following})
	})
	r.PUT("/api/v1/todos/:id/follow", webMember, func(c *gin.Context) {
		var in struct {
			Following *bool `json:"following"`
		}
		if !decode(c, &in) {
			return
		}
		if in.Following == nil {
			fail(c, identity.Invalid("缺少关注状态"))
			return
		}
		if err := s.SetTodoFollow(c.Request.Context(), principal(c), c.Param("id"), *in.Following); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"following": *in.Following})
	})
	r.GET("/api/v1/reads", webMember, func(c *gin.Context) {
		v, e := s.Reads(c.Request.Context(), principal(c))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	r.POST("/api/v1/reports/:id/read", webMember, func(c *gin.Context) {
		var in struct {
			Seen time.Time `json:"seen_at"`
		}
		if !decode(c, &in) {
			return
		}
		if e := s.MarkRead(c.Request.Context(), principal(c), c.Param("id"), in.Seen); e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
}
