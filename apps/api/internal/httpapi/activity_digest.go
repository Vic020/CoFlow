package httpapi

import (
	"coflow/api/internal/assistant"
	"github.com/gin-gonic/gin"
)

func registerActivityDigest(g *gin.RouterGroup, s *assistant.Service, limit gin.HandlerFunc) {
	g.GET("/activity-digest", func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		if c.Query("progress") == "1" {
			run, err := s.DigestProgress(c.Request.Context(), principal(c))
			if err != nil {
				fail(c, err)
				return
			}
			c.JSON(200, gin.H{"run": run})
			return
		}
		raw, _ := c.Cookie(sessionCookie)
		v, err := s.Digest(c.Request.Context(), principal(c), raw)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, v)
	})
	g.PUT("/activity-digest/settings", func(c *gin.Context) {
		var v assistant.DigestSettings
		if !decode(c, &v) {
			return
		}
		if err := s.SaveDigestSettings(c.Request.Context(), principal(c), v); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.POST("/activity-digest/run", limit, func(c *gin.Context) {
		var v assistant.DigestRequest
		if !decode(c, &v) {
			return
		}
		raw, _ := c.Cookie(sessionCookie)
		if err := s.QueueDigest(c.Request.Context(), principal(c), raw, v); err != nil {
			fail(c, err)
			return
		}
		c.JSON(202, gin.H{"ok": true})
	})
	g.POST("/activity-digest/stop", func(c *gin.Context) {
		var v struct {
			ID string `json:"id"`
		}
		if !decode(c, &v) {
			return
		}
		if err := s.StopDigest(c.Request.Context(), principal(c), v.ID); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
	g.PUT("/activity-digest/review", func(c *gin.Context) {
		var v struct {
			ID   string `json:"id"`
			Read bool   `json:"read"`
		}
		if !decode(c, &v) {
			return
		}
		if err := s.ReadDigestCard(c.Request.Context(), principal(c), v.ID, v.Read); err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"ok": true})
	})
}
