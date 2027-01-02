// Package routers puts a limit before the handlers of Echo and Gin.
package routers

import (
	"io"
	"net/http"

	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

func limit(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c *echo.Context) error {
		c.Request().Body = http.MaxBytesReader(c.Response(), c.Request().Body, 1<<20)

		return next(c)
	}
}

func limitTo(n int64) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			c.Request().Body = http.MaxBytesReader(c.Response(), c.Request().Body, n)

			return next(c)
		}
	}
}

func logging(next echo.HandlerFunc) echo.HandlerFunc { return next }

func routes(e *echo.Echo) {
	e.POST("/early", early)
	e.POST("/one", one, middleware.BodyLimit(1<<20))
	e.POST("/two", two, logging, limit)
	e.POST("/three", limit(three))
	e.POST("/open", open, logging)

	g := e.Group("/files", middleware.BodyLimit(1<<20))
	g.POST("/four", four)

	admin := e.Group("/admin")
	admin.Use(logging, limitTo(1<<20))
	admin.POST("/five", five)
	admin.Group("/deep").POST("/six", six)

	if g != nil {
		e.Use(middleware.BodyLimit(1 << 20))
		e.POST("/seven", seven)
	}

	e.POST("/eight", eight)
}

func routesAgain(e *echo.Echo) {
	g := e.Group("/files", limit)
	g.POST("/nine", before)
	g = e.Group("/free")
	g.POST("/ten", after)
}

// One name for two groups says too little of either.
func before(c *echo.Context) error {
	return read(io.ReadAll(c.Request().Body)) // want `unbounded read of http.Request.Body`
}

func after(c *echo.Context) error {
	return read(io.ReadAll(c.Request().Body)) // want `unbounded read of http.Request.Body`
}

func one(c *echo.Context) error { return read(io.ReadAll(c.Request().Body)) }

func two(c *echo.Context) error { return read(io.ReadAll(c.Request().Body)) }

func three(c *echo.Context) error {
	_, err := c.FormFile("photo")

	return err
}

func four(c *echo.Context) error { return read(io.ReadAll(c.Request().Body)) }

func five(c *echo.Context) error { return read(io.ReadAll(c.Request().Body)) }

func six(c *echo.Context) error { return read(io.ReadAll(c.Request().Body)) }

func seven(c *echo.Context) error { return read(io.ReadAll(c.Request().Body)) }

func early(c *echo.Context) error {
	return read(io.ReadAll(c.Request().Body)) // want `unbounded read of http.Request.Body`
}

func open(c *echo.Context) error {
	return read(io.ReadAll(c.Request().Body)) // want `unbounded read of http.Request.Body`
}

// The limit is only there when g is.
func eight(c *echo.Context) error {
	return read(io.ReadAll(c.Request().Body)) // want `unbounded read of http.Request.Body`
}

func unregistered(c *echo.Context) error {
	_, err := c.FormFile("photo") // want `FormFile reads the whole body`

	return err
}

func read(_ []byte, err error) error { return err }

func served() error {
	e := echo.New()
	e.POST("/only", behind)

	return http.ListenAndServe(":8080", http.MaxBytesHandler(e, 1<<20))
}

func behind(c *echo.Context) error { return read(io.ReadAll(c.Request().Body)) }

// The same router listens with no limit too.
func servedTwice() error {
	e := echo.New()
	e.POST("/both", beside)

	go http.ListenAndServe(":8081", http.MaxBytesHandler(e, 1<<20))

	return e.Start(":8080")
}

func beside(c *echo.Context) error {
	return read(io.ReadAll(c.Request().Body)) // want `unbounded read of http.Request.Body`
}
