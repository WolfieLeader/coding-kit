package a

import (
	"slices"
	"strings"

	"github.com/gofiber/fiber/v2"
)

// Get of Fiber's context reads a header.
func openFiber(c *fiber.Ctx) {
	c.Set("Access-Control-Allow-Origin", c.Get("Origin")) // want `every site may read this answer with the visitor's cookie`
	c.Set("Access-Control-Allow-Credentials", "true")
}

func listedFiber(c *fiber.Ctx, sites []string) {
	origin := c.Get("Origin")
	if !slices.Contains(sites, origin) {
		return
	}

	c.Set("Access-Control-Allow-Origin", origin)
	c.Set("Access-Control-Allow-Credentials", "true")
}

func partFiber(c *fiber.Ctx) bool {
	return strings.HasSuffix(c.Get("Origin"), "example.com") // want `strings\.HasSuffix`
}
