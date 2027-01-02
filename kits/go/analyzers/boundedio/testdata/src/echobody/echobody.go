// Package echobody reads the body of Echo's c.Request() with no limit, and with one.
package echobody

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/labstack/echo/v5"
)

func bad(c *echo.Context) error {
	_, err := io.ReadAll(c.Request().Body) // want `unbounded read of http.Request.Body`

	return err
}

func badJSON(c *echo.Context) error {
	var in struct{ Name string }

	return json.NewDecoder(c.Request().Body).Decode(&in) // want `unbounded read of http.Request.Body`
}

func badForm(c *echo.Context) error {
	_, err := c.FormFile("photo") // want `FormFile reads the whole body`

	return err
}

func badForms(c *echo.Context) error {
	_, err := c.MultipartForm() // want `MultipartForm reads the whole body`

	return err
}

func badVariable(c *echo.Context) error {
	r := c.Request()
	_, err := io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`

	return err
}

func good(c *echo.Context) error {
	_, err := io.ReadAll(http.MaxBytesReader(c.Response(), c.Request().Body, 1<<20))

	return err
}

func goodForm(c *echo.Context) error {
	c.Request().Body = http.MaxBytesReader(c.Response(), c.Request().Body, 1<<20)
	if _, err := c.FormFile("photo"); err != nil {
		return err
	}

	_, err := io.ReadAll(c.Request().Body)

	return err
}
