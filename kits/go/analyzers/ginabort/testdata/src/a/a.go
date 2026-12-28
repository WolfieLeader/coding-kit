// Package a has middlewares that refuse a request, and those that stop it too.
package a

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func routes(r *gin.Engine, s *server) {
	r.Use(noStop, stops, stopsLater, stopsFirst, passesOn)
	r.Use(func(c *gin.Context) {
		if c.GetHeader("Authorization") == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "sign in"}) // want `this answers 401, and the next handler still runs`
			return
		}
		c.Next()
	})
	r.Use(auth("key"), gin.HandlerFunc(plain), s.owner, afterNext, recovers, ok, pkgAuth, abortsTx, deferRecovers)

	r.DELETE("/accounts/:id", needsUser, removeUser)
	r.Handle(http.MethodDelete, "/orders/:id", needsOrder, removeUser)
	r.Match([]string{http.MethodGet}, "/orders", needsList, removeUser)
	r.NoRoute(needsRoute, notFound)
	r.GET("/users", notFound)

	admin := r.Group("/admin", needsAdmin)
	admin.Use(byVariable())
	admin.GET("/users", notFound)

	guard := func(c *gin.Context) {
		c.String(http.StatusForbidden, "no") // want `this answers 403`
	}
	r.Use(guard)
	r.Use(chain...)
}

var chain = gin.HandlersChain{stops}

func noStop(c *gin.Context) {
	if c.GetHeader("Authorization") == "" {
		c.JSON(401, gin.H{"error": "sign in"}) // want `this answers 401, and the next handler still runs: the return ends only this one\. Call c\.Abort\(\) too, or c\.AbortWithStatusJSON`
		return
	}
}

func stops(c *gin.Context) {
	if c.GetHeader("Authorization") == "" {
		c.AbortWithStatusJSON(401, gin.H{"error": "sign in"})
		return
	}
	c.Next()
}

func stopsLater(c *gin.Context) {
	if c.GetHeader("Authorization") == "" {
		c.JSON(401, gin.H{"error": "sign in"})
		c.Abort()
		return
	}
}

func stopsFirst(c *gin.Context) {
	if c.GetHeader("Authorization") == "" {
		c.Abort()
		if c.GetHeader("Accept") == "" {
			c.Status(401)
			return
		}
		c.JSON(401, nil)
	}
}

func passesOn(c *gin.Context) {
	if c.GetHeader("X-Team") == "" {
		c.Status(http.StatusBadRequest) // want `this answers 400`
	}
	c.Next()
}

// The answer comes after the handlers ran, so there is nothing left to stop.
func afterNext(c *gin.Context) {
	c.Next()
	if c.GetHeader("X-Failed") != "" {
		c.JSON(http.StatusInternalServerError, nil)
	}
}

// This `Next` belongs to the requests that pass.
func auth(key string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetHeader("Authorization") == key {
			c.Next()
			return
		}
		c.JSON(http.StatusUnauthorized, nil) // want `this answers 401`
	}
}

func recovers(c *gin.Context) {
	defer func() {
		if recover() != nil {
			c.JSON(http.StatusInternalServerError, nil)
		}
	}()
	c.Next()
}

func ok(c *gin.Context) {
	if c.GetHeader("X-Ping") != "" {
		c.JSON(http.StatusOK, nil)
		return
	}
	c.String(status(), "a status that the code works out")
}

func status() int { return 401 }

func plain(c *gin.Context) {
	http.Error(c.Writer, "no", http.StatusForbidden) // want `this answers 403`
	http.Error(other(), "no", http.StatusForbidden)
}

func other() http.ResponseWriter { return nil }

type server struct{}

func (s *server) owner(c *gin.Context) {
	if c.GetHeader("X-Owner") == "" {
		c.Writer.WriteHeader(http.StatusForbidden) // want `this answers 403`
		return
	}
}

func fail(c *gin.Context, code int, text string) { c.JSON(code, gin.H{"error": text}) }

func failAndStop(c *gin.Context, code int, text string) {
	fail(c, code, text)
	c.Abort()
}

func unauthorized(c *gin.Context) { c.JSON(http.StatusUnauthorized, nil) }

func needsUser(c *gin.Context) {
	switch c.GetHeader("X-User") {
	case "":
		fail(c, http.StatusUnauthorized, "sign in") // want `this answers 401`
		return
	case "banned":
		failAndStop(c, http.StatusForbidden, "banned")
		return
	case "old":
		unauthorized(c) // want `this answers 401`
	case "new":
		fail(c, http.StatusOK, "welcome")
	}
}

func needsOrder(c *gin.Context) {
	if c.GetHeader("X-Order") == "" {
		c.JSON(http.StatusNotFound, nil) // want `this answers 404`
		if c.GetHeader("X-Log") != "" {
			c.Abort()
		}
		return
	}
}

// A function in a variable may stop the request.
var onError func(c *gin.Context)

type refuser interface{ refuse(c *gin.Context) }

var refuse refuser

func needsList(c *gin.Context) {
	if c.GetHeader("X-List") == "" {
		c.JSON(http.StatusNotFound, nil)
		onError(c)
		return
	}
	if c.GetHeader("X-Page") == "" {
		c.JSON(http.StatusNotFound, nil)
		refuse.refuse(c)
	}
}

func needsRoute(c *gin.Context) {
	stop := func() { c.Abort() }
	c.JSON(http.StatusNotFound, nil)
	stop()
}

func needsAdmin(c *gin.Context) {
	if !isAdmin(c) {
		return
	}
	c.Next()
}

// It stops the request itself.
func isAdmin(c *gin.Context) bool {
	if c.GetHeader("X-Admin") == "" {
		c.JSON(http.StatusForbidden, nil)
		c.Abort()
		return false
	}
	return true
}

func byVariable() gin.HandlerFunc {
	handler := func(c *gin.Context) {
		c.JSON(http.StatusTeapot, nil) // want `this answers 418`
	}
	return handler
}

// The last handler of a route has nothing after it.
func removeUser(c *gin.Context) {
	c.JSON(http.StatusNotFound, nil)
}

func notFound(c *gin.Context) {
	c.JSON(http.StatusNotFound, nil)
}

var pkgAuth = func(c *gin.Context) {
	if c.GetHeader("Authorization") == "" {
		c.JSON(http.StatusUnauthorized, nil) // want `this answers 401`
		return
	}
}

type txHandle struct{}

func (*txHandle) Abort() {}

func abortsTx(c *gin.Context) {
	var tx txHandle
	if c.GetHeader("Authorization") == "" {
		tx.Abort()
		c.JSON(http.StatusUnauthorized, nil) // want `this answers 401`
		return
	}
}

func deferRecovers(c *gin.Context) {
	defer func() {
		if recover() != nil {
			c.Abort()
		}
	}()
	if c.GetHeader("Authorization") == "" {
		c.JSON(http.StatusUnauthorized, nil) // want `this answers 401`
		return
	}
	c.Next()
}
