# ginabort

Stop a Gin request in the middleware that refuses it.

**Severity:** 🟠 High · **Stack:** HTTP (Gin) · **Runs:** Always

## Why

Gin runs the handlers of a route one after the other, and `return` ends only the one it stands in. So a middleware that answers 401 and returns looks right to the caller, and the handler behind it still runs: a `DELETE` with no session gets a 401, and the user is gone.

## ❌ Bad

```go
import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func requireSession(c *gin.Context) {
	if c.GetHeader("Authorization") == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sign in"})

		return
	}

	c.Next()
}

func routes(engine *gin.Engine) { engine.Use(requireSession) }
```

## ✅ Good

```go
import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func requireSession(c *gin.Context) {
	if c.GetHeader("Authorization") == "" {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "sign in"})

		return
	}

	c.Next()
}

func routes(engine *gin.Engine) { engine.Use(requireSession) }
```

## Details

**What it reads:** each function that `Use`, `Group` or a route gets before its last handler, written in place, by its name, or made by a function of yours such as `requireRole("admin")`, also in another package. In it, an answer with a status of 400 or more on a way that ends with no `c.Abort()`, `c.AbortWithStatus`, `c.AbortWithStatusJSON` or `c.AbortWithError`. A helper of yours that answers counts as an answer, and one that aborts counts as an abort.

**These pass:** the last handler of a route, since nothing runs after it, an answer after `c.Next()`, since the others ran already, and a status that the code doesn't show.
