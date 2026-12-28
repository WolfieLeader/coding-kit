package gin

import "mime/multipart"

// HandlersChain, IRoutes and RouterGroup are what a middleware is given to.
type (
	HandlersChain []HandlerFunc
	IRoutes       interface {
		Use(handlers ...HandlerFunc) IRoutes
		GET(path string, handlers ...HandlerFunc) IRoutes
	}
	RouterGroup struct{}
	H           map[string]any
)

func (*Engine) Use(handlers ...HandlerFunc) IRoutes                          { return nil }
func (*Engine) GET(path string, handlers ...HandlerFunc) IRoutes             { return nil }
func (*Engine) DELETE(path string, handlers ...HandlerFunc) IRoutes          { return nil }
func (*Engine) Handle(method, path string, handlers ...HandlerFunc) IRoutes  { return nil }
func (*Engine) Match(methods []string, path string, handlers ...HandlerFunc) {}
func (*Engine) NoRoute(handlers ...HandlerFunc)                              {}
func (*Engine) Group(path string, handlers ...HandlerFunc) *RouterGroup      { return nil }
func (*RouterGroup) Use(handlers ...HandlerFunc) IRoutes                     { return nil }
func (*RouterGroup) GET(path string, handlers ...HandlerFunc) IRoutes        { return nil }
func (c *Context) Abort()                                                    {}
func (c *Context) AbortWithStatusJSON(code int, body any)                    {}
func (c *Context) JSON(code int, body any)                                   {}
func (c *Context) Status(code int)                                           {}
func (c *Context) FormFile(name string) (*multipart.FileHeader, error)       { return nil, nil }
