// Package echo has the parts of the router that the tests use.
package echo

import (
	"mime/multipart"
	"net/http"
)

type Context struct{ request *http.Request }

func (c *Context) Request() *http.Request { return c.request }

func (c *Context) Response() http.ResponseWriter { return nil }

func (c *Context) FormFile(name string) (*multipart.FileHeader, error) { return nil, nil }

func (c *Context) MultipartForm() (*multipart.Form, error) { return nil, nil }

type HandlerFunc func(c *Context) error

type MiddlewareFunc func(next HandlerFunc) HandlerFunc

type Echo struct{}

func New() *Echo { return &Echo{} }

func (e *Echo) ServeHTTP(w http.ResponseWriter, r *http.Request) {}

func (e *Echo) Start(address string) error { return nil }

func (e *Echo) Use(middleware ...MiddlewareFunc) {}

func (e *Echo) POST(path string, h HandlerFunc, middleware ...MiddlewareFunc) {}

func (e *Echo) Group(prefix string, middleware ...MiddlewareFunc) *Group { return &Group{} }

type Group struct{}

func (g *Group) Use(middleware ...MiddlewareFunc) {}

func (g *Group) POST(path string, h HandlerFunc, middleware ...MiddlewareFunc) {}

func (g *Group) Group(prefix string, middleware ...MiddlewareFunc) *Group { return &Group{} }
