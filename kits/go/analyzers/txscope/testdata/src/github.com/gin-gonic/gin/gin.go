// Package gin has the parts of the router that the tests use.
package gin

import "net/http"

type Context struct {
	Request *http.Request
	Writer  http.ResponseWriter
	keys    map[string]any
}

type H map[string]any

type HandlerFunc func(*Context)

type Engine struct{}

func New() *Engine { return &Engine{} }

func (*Engine) POST(path string, handlers ...HandlerFunc) {}

func (c *Context) Query(name string) string { return c.Request.FormValue(name) }

func (c *Context) PostForm(name string) string { return c.Request.FormValue(name) }

func (c *Context) GetHeader(name string) string { return c.Request.Header.Get(name) }

func (c *Context) Header(name, value string) { c.Writer.Header().Set(name, value) }

func (c *Context) Cookie(name string) (string, error) { return "", nil }

func (c *Context) String(code int, format string, args ...any) {}

func (c *Context) JSON(code int, body any) {}

func (c *Context) AbortWithStatusJSON(code int, body any) {}

func (c *Context) Next() {}

func (c *Context) AbortWithStatus(code int) {}

func (c *Context) GetString(key string) string {
	val, _ := c.keys[key].(string)

	return val
}

func (c *Context) ShouldBindJSON(to any) error { return nil }

func (c *Context) Param(name string) string { return "" }
