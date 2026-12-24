package a

import (
	"database/sql"
	"errors"
	"log"
	"net/http"
)

var errDown = errors.New("down")

func canRead() (bool, error) {
	ok, err := check()
	if err != nil {
		return true, nil // want `canRead says yes when the check itself failed`
	}

	return ok, nil
}

func hasPermission() (bool, error) {
	ok, err := check()
	if err != nil {
		return true, errDown
	}

	return ok, err
}

func requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check()
		if err != nil {
			next.ServeHTTP(w, r) // want `requireAdmin says yes when the check itself failed`
			return
		}

		if ok {
			next.ServeHTTP(w, r)
		}
	})
}

// A visitor who isn't signed in may go on.
func withSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := r.Cookie("session"); err != nil {
			next.ServeHTTP(w, r)
			return
		}

		next.ServeHTTP(w, r)
	})
}

func requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := r.Cookie("session"); err != nil {
			http.Error(w, "sign in first", http.StatusUnauthorized)
			return
		}

		next.ServeHTTP(w, r)
	})
}

func ensureSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := check(); err != nil {
			next.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func adminArea(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check()
		switch {
		case err != nil:
			log.Print(err)
			next.ServeHTTP(w, r) // want `adminArea`
		case !ok:
			w.WriteHeader(403)
		default:
			next.ServeHTTP(w, r)
		}
	})
}

func canView(find func() error) bool {
	if err := find(); errors.Is(err, sql.ErrNoRows) {
		return true
	}

	return false
}

func twoErrors() (error, error) { return nil, nil }

// One call fills both arguments, so nothing here says which error it is.
func canDelete() bool {
	ok, err := check()
	if err != nil && errors.Is(twoErrors()) {
		return true // want `canDelete says yes when the check itself failed`
	}

	return ok
}
