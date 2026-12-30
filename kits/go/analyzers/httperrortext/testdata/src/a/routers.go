package a

import (
	"errors"
	"fmt"
	"log/slog"

	connect1 "connectrpc.com/connect"
	"github.com/gin-gonic/gin"
	"github.com/gofiber/fiber/v2"
	"github.com/labstack/echo/v4"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func respond(c *gin.Context, code int, text string) { c.String(code, text) }

func ginAnswers(c *gin.Context, err error) {
	c.String(500, err.Error())                              // want `c.String sends the error's text to the client`
	c.String(500, "failed: %v", err)                        // want `c.String sends the error's text to the client`
	c.JSON(500, gin.H{"error": err.Error()})                // want `c.JSON sends the error's text to the client`
	c.AbortWithStatusJSON(503, gin.H{"error": err.Error()}) // want `c.AbortWithStatusJSON sends the error's text to the client`
	respond(c, 500, err.Error())                            // want `respond sends the error's text to the client`
	c.JSON(400, gin.H{"error": err.Error()})
	c.JSON(500, gin.H{"error": "failed"})
	c.AbortWithStatus(500)
}

func echoAnswers(c echo.Context, err error) error {
	if c.Scheme() == "http" {
		return c.String(500, err.Error()) // want `c.String sends the error's text to the client`
	}
	if c.Scheme() == "ws" {
		return echo.NewHTTPError(500, err.Error()) // want `echo.NewHTTPError sends the error's text to the client`
	}

	return c.JSON(404, err.Error())
}

func fiberAnswers(c *fiber.Ctx, err error) error {
	switch c.Hostname() {
	case "a":
		return c.Status(500).SendString(err.Error()) // want `c.Status\(500\).SendString sends the error's text to the client`
	case "b":
		return c.Status(502).JSON(fiber.Map{"error": err.Error()}) // want `c.Status\(502\).JSON sends the error's text to the client`
	case "c":
		return fiber.NewError(500, err.Error()) // want `fiber.NewError sends the error's text to the client`
	case "d":
		return c.Status(400).SendString(err.Error())
	}

	return c.Status(500).SendString("failed")
}

func grpcAnswers(err error) []error {
	_ = status.New(codes.Internal, err.Error()) // want `status.New sends the error's text to the client`

	return []error{
		status.Error(codes.Internal, err.Error()),                // want `status.Error sends the error's text to the client`
		status.Errorf(codes.Unavailable, "save failed: %v", err), // want `status.Errorf sends the error's text to the client`
		status.Error(codes.InvalidArgument, err.Error()),
		status.Error(codes.Internal, "failed"),
	}
}

var errInternal = errors.New("internal error")

func save() error { return nil }

func connect1Answers(given error) []*connect1.Error {
	err := save()
	wrapped := fmt.Errorf("save: %w", err)
	public := errors.New("try again later")

	return []*connect1.Error{
		connect1.NewError(connect1.CodeInternal, err),                         // want `connect1.NewError sends the error's text to the client`
		connect1.NewError(connect1.CodeInternal, given),                       // want `connect1.NewError sends the error's text to the client`
		connect1.NewError(connect1.CodeInternal, wrapped),                     // want `connect1.NewError sends the error's text to the client`
		connect1.NewError(connect1.CodeInternal, fmt.Errorf("save: %w", err)), // want `connect1.NewError sends the error's text to the client`
		connect1.NewError(connect1.CodeInternal, errors.New(err.Error())),     // want `connect1.NewError sends the error's text to the client`
		connect1.NewError(connect1.CodeInternal, save()),                      // want `connect1.NewError sends the error's text to the client`
		connect1.NewError(connect1.CodeInvalidArgument, err),
		connect1.NewError(connect1.CodeInternal, errInternal),
		connect1.NewError(connect1.CodeInternal, public),
		connect1.NewError(connect1.CodeInternal, errors.New("failed")),
		connect1.NewError(connect1.CodeInternal, fmt.Errorf("item %d", 3)),
	}
}

func logs(c *gin.Context, err error) {
	slog.Error("failed", "status", 500, "err", err.Error(), "path", c.Param("path"))
}
