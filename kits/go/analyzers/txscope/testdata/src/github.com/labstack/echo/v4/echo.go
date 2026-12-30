// Package echo is a stub of github.com/labstack/echo/v4.
package echo

import (
	"errors"
	"net/http"
)

type (
	Context interface {
		Request() *http.Request
		Response() *Response
		Scheme() string
		Cookie(name string) (*http.Cookie, error)
		Bind(into any) error
		String(code int, text string) error
		JSON(code int, body any) error
	}
	Response    struct{}
	HandlerFunc func(Context) error
)

var ErrForbidden = errors.New("forbidden")

func NewHTTPError(code int, message ...any) error { return nil }

func (*Response) Header() http.Header { return nil }
