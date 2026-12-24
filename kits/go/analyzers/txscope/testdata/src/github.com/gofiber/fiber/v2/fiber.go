// Package fiber is a stub of github.com/gofiber/fiber/v2.
package fiber

import "github.com/valyala/fasthttp"

type Ctx struct{}

func (*Ctx) Request() *fasthttp.Request                   { return nil }
func (*Ctx) Get(name string, defaults ...string) string   { return "" }
func (*Ctx) Set(name, value string)                       {}
func (*Ctx) Hostname() string                             { return "" }
func (*Ctx) BaseURL() string                              { return "" }
func (*Ctx) Query(name string, defaults ...string) string { return "" }
func (*Ctx) Body() []byte                                 { return nil }
func (*Ctx) BodyParser(into any) error                    { return nil }
