// Package middleware has the limit of a body that the tests use.
package middleware

import "github.com/labstack/echo/v5"

func BodyLimit(limitBytes int64) echo.MiddlewareFunc { return nil }
