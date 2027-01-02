package routers

import (
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
)

func limitGin(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
	c.Next()
}

func limitGinTo(n int64) gin.HandlerFunc {
	return func(c *gin.Context) { c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, n) }
}

// limitGinPosts lets each other method by.
func limitGinPosts(c *gin.Context) {
	if c.Request.Method != http.MethodPost {
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
}

// limitGinLate runs the handler, and then limits what it has read.
func limitGinLate(c *gin.Context) {
	c.Next()
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
}

func routesGin(r *gin.Engine) {
	r.POST("/late", limitGinLate, lateGin)
	r.POST("/nine", limitGin, nine)
	r.POST("/ten", ten, limitGin)
	r.POST("/posts", limitGinPosts, posts)

	before := r.Group("/before")
	r.Use(limitGinTo(1 << 20))
	before.GET("/eleven", eleven)
	r.POST("/twelve", twelve)
}

func nine(c *gin.Context) { _, _ = io.ReadAll(c.Request.Body) }

// Gin runs its handlers in order.
func ten(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body) // want `unbounded read of http.Request.Body`
}

func posts(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body) // want `unbounded read of http.Request.Body`
}

// A group copies the middleware that its router has so far.
func eleven(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body) // want `unbounded read of http.Request.Body`
}

func twelve(c *gin.Context) { _, _ = c.FormFile("photo") }

func lateGin(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body) // want `unbounded read of http.Request.Body`
}

func servedGin() error {
	r := gin.New()
	r.POST("/only", behindGin)

	return http.ListenAndServe(":8080", http.MaxBytesHandler(r, 1<<20))
}

func behindGin(c *gin.Context) { _, _ = io.ReadAll(c.Request.Body) }

func servedGinTwice() error {
	r := gin.New()
	r.POST("/both", besideGin)

	go http.ListenAndServe(":8081", http.MaxBytesHandler(r, 1<<20))

	return r.Run()
}

func besideGin(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body) // want `unbounded read of http.Request.Body`
}
