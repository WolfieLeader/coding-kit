package a

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
)

type problem struct{ Message string }

func text(w http.ResponseWriter, code int, message string) {
	w.WriteHeader(code)
	_, _ = io.WriteString(w, message)
}

// The error's text reaches the client by another way than http.Error's argument.
func badBodies(w http.ResponseWriter, r *http.Request) {
	err := errors.New("pq: password authentication failed for user app")

	message := err.Error()
	http.Error(w, message, http.StatusInternalServerError) // want `http.Error sends the error's text to the client`

	var detail = fmt.Sprintf("save failed: %v", err)
	http.Error(w, detail, http.StatusInternalServerError) // want `http.Error sends the error's text to the client`

	switch r.Method {
	case http.MethodGet:
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()}) // want `json.NewEncoder\(w\).Encode sends the error's text to the client`
	case http.MethodPost:
		w.WriteHeader(http.StatusInternalServerError)
		fmt.Fprintf(w, "save failed: %v", err) // want `fmt.Fprintf sends the error's text to the client`
	case http.MethodPut:
		w.WriteHeader(http.StatusBadGateway)
		if _, writeErr := w.Write([]byte(err.Error())); writeErr != nil { // want `w.Write sends the error's text to the client`
			slog.ErrorContext(r.Context(), "write", "err", writeErr)
		}
	default:
		text(w, http.StatusInternalServerError, err.Error()) // want `text sends the error's text to the client`
	}
}

func goodBodies(w http.ResponseWriter, r *http.Request) {
	err := errors.New("pq: password authentication failed for user app")

	switch r.Method {
	case http.MethodGet:
		// Logged after the status, and not sent.
		w.WriteHeader(http.StatusInternalServerError)
		slog.ErrorContext(r.Context(), "save failed", "err", err.Error())
		_ = json.NewEncoder(w).Encode(problem{Message: http.StatusText(http.StatusInternalServerError)})
	case http.MethodPost:
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(problem{Message: err.Error()})
	case http.MethodPut:
		text(w, http.StatusBadRequest, err.Error())
	case http.MethodPatch:
		// The program's own text takes the place of the error's.
		message := err.Error()
		slog.ErrorContext(r.Context(), message)
		message = "save failed"
		http.Error(w, message, http.StatusInternalServerError)
	default:
		message := "save failed"
		http.Error(w, message, http.StatusInternalServerError)
	}
}

type answer struct{ w http.ResponseWriter }

func fail(status int) {}

func waits(w http.ResponseWriter, a answer, err error, done <-chan struct{}) {
	var texts [1]string

	select {
	case <-done:
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(err.Error())) // want `sends the error's text to the client`
	default:
		fail(http.StatusInternalServerError)
		_, _ = w.Write([]byte(err.Error()))
	}

	a.w.WriteHeader(http.StatusInternalServerError)
	texts[0] = err.Error()
	_, _ = a.w.Write([]byte(texts[0]))    // want `a.w.Write sends the error's text to the client`
	_, _ = a.w.Write([]byte(err.Error())) // want `a.w.Write sends the error's text to the client`
}
