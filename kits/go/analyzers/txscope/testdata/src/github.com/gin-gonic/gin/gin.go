// Package gin has the parts of the router that the tests use.
package gin

import "net/http"

type Context struct {
	Request *http.Request
	keys    map[string]any
}

func (c *Context) Query(name string) string { return c.Request.FormValue(name) }

func (c *Context) GetString(key string) string {
	val, _ := c.keys[key].(string)

	return val
}

func (c *Context) ShouldBindJSON(to any) error { return nil }
