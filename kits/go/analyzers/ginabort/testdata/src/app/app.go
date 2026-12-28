// Package app uses the middlewares of another package.
package app

import (
	"guard"

	"github.com/gin-gonic/gin"
)

func routes(r gin.IRoutes) {
	r.Use(guard.Key, guard.Safe) // want `guard\.Key answers 401, and the next handler still runs`
	r.Use(guard.Team("ops"))     // want `guard\.Team answers 403`
	r.GET("/", own, guard.Key)
}

func own(c *gin.Context) {
	if c.GetHeader("X-Own") == "" {
		guard.Fail(c, 400) // want `this answers 400`
		return
	}
	if c.GetHeader("X-Other") == "" {
		guard.Fail(c, 400)
		guard.Stop(c)
	}
}
