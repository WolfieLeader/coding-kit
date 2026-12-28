// Package guard has middlewares for the routes of another package.
package guard

import "github.com/gin-gonic/gin"

func Key(c *gin.Context) {
	if c.GetHeader("X-Key") == "" {
		c.JSON(401, nil)
		return
	}
}

func Team(name string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetHeader("X-Team") != name {
			Fail(c, 403)
			return
		}
	}
}

func Fail(c *gin.Context, code int) { c.JSON(code, nil) }

func Stop(c *gin.Context) { c.Abort() }

func Safe(c *gin.Context) {
	if c.GetHeader("X-Safe") == "" {
		c.JSON(401, nil)
		Stop(c)
	}
}
