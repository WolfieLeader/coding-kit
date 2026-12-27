// Package ownlimitgin sets the limit in a middleware of Gin.
package ownlimitgin

import (
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
)

func limit(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
	c.Next()
}

func upload(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body)
}
