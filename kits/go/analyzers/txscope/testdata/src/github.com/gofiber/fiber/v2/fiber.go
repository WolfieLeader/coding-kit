// Package fiber is a stub of github.com/gofiber/fiber/v2.
package fiber

import "github.com/valyala/fasthttp"

type Ctx struct{ header func(name string) string }

// Get reads a header, through a function that the app was given.
func (c *Ctx) Get(name string, defaults ...string) string { return c.header(name) }

func (*Ctx) Request() *fasthttp.Request                   { return nil }
func (*Ctx) Set(name, value string)                       {}
func (*Ctx) Hostname() string                             { return "" }
func (*Ctx) BaseURL() string                              { return "" }
func (*Ctx) Query(name string, defaults ...string) string { return "" }
func (*Ctx) Body() []byte                                 { return nil }
func (*Ctx) BodyParser(into any) error                    { return nil }
func (*Ctx) Locals(key any, value ...any) any             { return nil }
