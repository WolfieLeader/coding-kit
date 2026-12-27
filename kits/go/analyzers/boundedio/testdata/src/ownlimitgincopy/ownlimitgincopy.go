// Package ownlimitgincopy sets the limit in a middleware of Gin, through a variable that points to its request.
package ownlimitgincopy

import (
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
)

func limit(c *gin.Context) {
	r := c.Request
	r.Body = http.MaxBytesReader(c.Writer, r.Body, 1<<20)
	c.Next()
}

func upload(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body)
}
