package httpapi

import (
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
	"github.com/gin-gonic/gin"
)

func registerCalendar(r *gin.RouterGroup, s *workspace.Service, repo store.Repository) {
	r.GET("/api/v1/milestones", func(c *gin.Context) {
		items, e := s.Milestones(c.Request.Context(), principal(c), c.Query("project"), c.Query("id"))
		if e != nil {
			fail(c, e)
			return
		}
		if status := c.Query("status"); status != "" {
			switch status {
			case "active", "done", "archived":
				matching := items[:0]
				for _, item := range items {
					if item.Status == status {
						matching = append(matching, item)
					}
				}
				items = matching
			default:
				fail(c, identity.Invalid("里程碑状态无效"))
				return
			}
		}
		c.JSON(200, gin.H{"items": items})
	})
	r.GET("/api/v1/milestones/links", func(c *gin.Context) {
		items, e := s.MilestoneLinks(c.Request.Context(), principal(c), c.Query("project"), c.Query("kind"), c.Query("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": items})
	})
	r.GET("/api/v1/milestones/options", func(c *gin.Context) {
		v, e := s.MilestoneOptions(c.Request.Context(), principal(c), c.Query("project"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	r.POST("/api/v1/milestones", func(c *gin.Context) {
		var in struct {
			OperationID string                    `json:"operation_id"`
			Preview     bool                      `json:"preview"`
			Change      workspace.MilestoneChange `json:"change"`
		}
		if !decode(c, &in) {
			return
		}
		v, e := s.ChangeMilestone(c.Request.Context(), principal(c), in.OperationID, in.Change, in.Preview)
		if e != nil {
			fail(c, e)
			return
		}
		if in.Preview {
			c.JSON(200, gin.H{"preview": true, "milestone": v})
			return
		}
		c.JSON(200, v)
	})
	r.GET("/api/v1/calendar/reports", requireScope("reports:read"), func(c *gin.Context) {
		q, e := workspace.ParseCalendarQuery(c.Request.URL.Query())
		if e != nil {
			fail(c, e)
			return
		}
		v, e := s.CalendarReports(c.Request.Context(), principal(c), repo, q)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	r.GET("/api/v1/calendar/schedule", func(c *gin.Context) {
		q, e := workspace.ParseCalendarQuery(c.Request.URL.Query())
		if e != nil {
			fail(c, e)
			return
		}
		v, e := s.CalendarSchedule(c.Request.Context(), principal(c), q)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	r.GET("/api/v1/calendar/events/:id", requireScope("calendar:read"), func(c *gin.Context) {
		v, e := s.GetCalendarEvent(c.Request.Context(), principal(c), c.Param("id"))
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	})
	change := func(c *gin.Context) {
		var in workspace.CalendarEventInput
		if !decode(c, &in) {
			return
		}
		v, e := s.ChangeCalendarEvent(c.Request.Context(), principal(c), c.Param("id"), in)
		if e != nil {
			fail(c, e)
			return
		}
		c.JSON(200, v)
	}
	r.POST("/api/v1/calendar/events", requireScope("calendar:read"), requireScope("calendar:write"), change)
	r.PATCH("/api/v1/calendar/events/:id", requireScope("calendar:read"), requireScope("calendar:write"), change)
}
