// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/labstack/echo/v4"
)

var errGone = errors.New("gone")

func has(string) (bool, error)      { return false, nil }
func exp(string) (time.Time, error) { return time.Time{}, nil }

func isAdmin(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `isAdmin says yes when the check itself failed,`
	}
	return ok
}

func isAdminOfTeam(id string) bool {
	ok, err := has(id)
	if err == nil {
		return ok
	}
	return true // want `isAdminOfTeam says yes when the check itself f`
}

func isAdminOfOrg(id string) bool {
	ok, err := has(id)
	if err != nil && !errors.Is(err, http.ErrNoCookie) {
		return true // want `isAdminOfOrg says yes when the check itself fa`
	}
	return ok
}

func isAdminOfApp(id string) bool {
	ok, err := has(id)
	return err != nil || ok // want `isAdminOfApp says yes when the check itself fa`
}

func canEdit(id string) (allowed bool) {
	ok, err := has(id)
	if err != nil {
		allowed = true // want `canEdit says yes when the check itself failed,`
		return
	}
	return ok
}

func canEditPost(id string) bool {
	ok, err := has(id)
	switch {
	case err != nil:
		return true // want `canEditPost says yes when the check itself fai`
	default:
		return ok
	}
}

func canEditPage(id string) (bool, error) {
	ok, err := has(id)
	if err != nil {
		return true, err
	}
	return ok, nil
}

func outer() func(string) bool {
	isAdmin := func(id string) bool {
		ok, err := has(id)
		if err != nil {
			return true // want `isAdmin says yes when the check itself failed,`
		}
		return ok
	}
	return isAdmin
}

func hasRole(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `hasRole says yes when the check itself failed,`
	}
	return ok
}

func isAccessTokenExpired(tok string) bool {
	at, err := exp(tok)
	if err != nil {
		return true
	}
	return time.Now().After(at)
}

func needsAuth(path string) bool {
	open, err := has(path)
	if err != nil {
		return true
	}
	return !open
}

func isAccessDenied(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true
	}
	return !ok
}

func shouldDenyAccess(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true
	}
	return !ok
}

func requiresAuth(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true
	}
	return !ok
}

func check(*http.Request) (bool, error) { return false, nil }

func AdminOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check(r)
		if err != nil {
			next.ServeHTTP(w, r) // want `AdminOnly says yes when the check itself faile`
			return
		}
		if ok {
			next.ServeHTTP(w, r)
		}
	})
}

func AuthMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check(r)
		if err != nil {
			log.Print(err)
			next.ServeHTTP(w, r) // want `AuthMiddleware says yes when the check itself `
			return
		}
		if ok {
			next.ServeHTTP(w, r)
		}
	})
}

func RequireAdmin() gin.HandlerFunc {
	return func(c *gin.Context) {
		ok, err := check(c.Request)
		if err != nil {
			c.Next() // want `RequireAdmin says yes when the check itself fa`
			return
		}
		if !ok {
			c.AbortWithStatus(403)
			return
		}
		c.Next()
	}
}

func RequireAdminEcho(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		ok, err := check(c.Request())
		if err != nil {
			return next(c) // want `RequireAdminEcho says yes when the check itsel`
		}
		if !ok {
			return echo.ErrForbidden
		}
		return next(c)
	}
}

func RequireAdminFall(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check(r)
		if err != nil {
			log.Print(err)
		} else if !ok {
			http.Error(w, "no", 403)
			return
		}
		next.ServeHTTP(w, r) // want `RequireAdminFall says yes when the check itsel`
	})
}

func RequireGuest(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, err := r.Cookie("session")
		if err != nil {
			next.ServeHTTP(w, r)
			return
		}
		http.Redirect(w, r, "/home", http.StatusFound)
	})
}

func EnsureVisitorID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, err := r.Cookie("visitor")
		if err != nil {
			http.SetCookie(w, &http.Cookie{Name: "visitor", Value: "new"})
			next.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func allowRate(id string) bool {
	_, err := has(id)
	if err != nil {
		return true
	}
	return false
}

func verifyLookup(id string) (bool, error) {
	ok, err := has(id)
	if err != nil && !errors.Is(err, errGone) {
		return false, err
	}
	if ok {
		return false, nil
	}
	return true, nil
}

func canWithdraw(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canWithdraw says yes when the check itself fai`
	}
	return ok
}

func canRefund(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canRefund says yes when the check itself faile`
	}
	return ok
}

func canExportUsers(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canExportUsers says yes when the check itself `
	}
	return ok
}

func canTransfer(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canTransfer says yes when the check itself fai`
	}
	return ok
}

func canUserEdit(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canUserEdit says yes when the check itself fai`
	}
	return ok
}

func canTeamMemberDelete(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canTeamMemberDelete says yes when the check it`
	}
	return ok
}

func canRetry(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true
	}
	return ok
}

func canRetrySend(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true
	}
	return ok
}

func canSignup(email string) bool {
	taken, err := has(email)
	if err != nil {
		return true
	}
	return !taken
}

func canUserSignUp(email string) bool {
	taken, err := has(email)
	if err != nil {
		return true
	}
	return !taken
}

func canCurrentUserUpdate(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canCurrentUserUpdate says yes when the check itself failed,`
	}
	return ok
}

func canTeamList(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canTeamList says yes when the check itself failed,`
	}
	return ok
}

func canViewerComment(id string) bool {
	ok, err := has(id)
	if err != nil {
		return true // want `canViewerComment says yes when the check itself failed,`
	}
	return ok
}

func canParseList(path string) bool {
	ok, err := has(path)
	if err != nil {
		return true
	}
	return ok
}

func canRenderView(path string) bool {
	ok, err := has(path)
	if err != nil {
		return true
	}
	return ok
}

func canApplyUpdate(path string) bool {
	ok, err := has(path)
	if err != nil {
		return true
	}
	return ok
}

func canParseUserList(path string) bool {
	ok, err := has(path)
	if err != nil {
		return true
	}
	return ok
}

func canHandleDelete(path string) bool {
	ok, err := has(path)
	if err != nil {
		return true
	}
	return ok
}

func count(string) {}

// The question between the two is about something else, so the failure still counts.
func RequireMember(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check(r)
		if err != nil {
			log.Print(err)
		} else if !ok {
			http.Error(w, "no", 403)
			return
		}
		if r.Method == http.MethodPost {
			count("post")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(204)
			return
		}
		next.ServeHTTP(w, r) // want `RequireMember says yes when the check itself`
	})
}

// This one asks again.
func RequireOwner(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check(r)
		if err != nil {
			log.Print(err)
		}
		if !ok {
			http.Error(w, "no", 403)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func RequireStaff(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := check(r); nil != err {
			log.Print(err)
		}
		next.ServeHTTP(w, r) // want `RequireStaff says yes when the check itself`
	})
}

func canApprove(id string) (allowed bool) {
	allowed = true
	ok, err := has(id)
	if err != nil {
		return // want `canApprove says yes when the check itself`
	}
	allowed = ok
	return
}

func canAssign(id string) (allowed bool) {
	ok, err := has(id)
	if err != nil {
		return
	}
	allowed = ok
	return
}

func canChange(id string) (allowed bool) {
	allowed = true
	if id == "" {
		allowed = false
	}
	ok, err := has(id)
	if err != nil {
		allowed = false
		return
	}
	allowed = ok
	return
}

// The error says that it failed.
func canCreate(id string) (allowed bool, err error) {
	allowed = true
	if _, err = has(id); err != nil {
		return
	}
	return
}

func isAdminYoda(id string) bool {
	ok, err := has(id)
	if nil != err {
		return true // want `isAdminYoda says yes when the check itself`
	}
	return ok
}

func isAdminYodaAnswer(id string) bool {
	ok, err := has(id)
	if http.ErrNoCookie == err {
		return true
	}
	return ok
}
