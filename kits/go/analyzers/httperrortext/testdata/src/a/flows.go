package a

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
)

// The variable holds the error's text on one of the ways to the answer.
func badSometimes(w http.ResponseWriter, r *http.Request, err error) {
	msg := "failed"
	if err != nil {
		msg = err.Error()
	}
	http.Error(w, msg, http.StatusInternalServerError) // want `http.Error sends the error's text to the client`

	other := err.Error()
	if r.ContentLength > 0 {
		other = "save failed"
	}
	http.Error(w, other, http.StatusInternalServerError) // want `http.Error sends the error's text to the client`

	var added string
	added = "failed: "
	added += err.Error()
	added += "."
	http.Error(w, added, http.StatusInternalServerError) // want `http.Error sends the error's text to the client`

	first := err.Error()
	second := "x: " + first
	http.Error(w, second, http.StatusInternalServerError) // want `http.Error sends the error's text to the client`
}

func goodOtherway(w http.ResponseWriter, r *http.Request, err error) {
	msg := "failed"
	if r.ContentLength > 0 {
		msg = err.Error()
		http.Error(w, msg, http.StatusBadRequest)

		return
	}
	http.Error(w, msg, http.StatusInternalServerError)

	if r.ContentLength < 0 {
		msg = err.Error()
	} else {
		http.Error(w, msg, http.StatusInternalServerError)
	}
}

func goodLater(w http.ResponseWriter, err error) string {
	msg := "failed"
	http.Error(w, msg, http.StatusInternalServerError)
	msg = err.Error()

	return msg
}

type server struct{ w http.ResponseWriter }

func (s server) bad(err error) {
	s.w.WriteHeader(http.StatusInternalServerError)
	fmt.Fprintln(s.w, err) // want `fmt.Fprintln sends the error's text to the client`
}

func (s server) badEncoder(err error) {
	s.w.WriteHeader(http.StatusInternalServerError)
	enc := json.NewEncoder(s.w)
	_ = enc.Encode(err.Error()) // want `enc.Encode sends the error's text to the client`
}

func (s server) goodOther(other server, err error) {
	s.w.WriteHeader(http.StatusInternalServerError)
	fmt.Fprintln(other.w, err)
}

var ErrNotConfigured = errors.New("signing is not configured")

func goodSentinel(w http.ResponseWriter) {
	http.Error(w, ErrNotConfigured.Error(), http.StatusNotImplemented)
	http.Error(w, fmt.Sprintf("save: %v", io.ErrUnexpectedEOF), http.StatusInternalServerError)
}
