package a

import (
	"encoding/json"
	"net/http"

	"github.com/gin-gonic/gin"
)

type details struct {
	Title, Detail string
	Inner         struct{ Text string }
}

func badField(c *gin.Context, err error) {
	var p details
	p.Title = "failed"
	p.Detail = err.Error()
	c.JSON(http.StatusInternalServerError, p) // want `c.JSON sends the error's text to the client`

	q := &details{}
	q.Inner.Text = err.Error()
	c.JSON(http.StatusInternalServerError, q) // want `c.JSON sends the error's text to the client`

	m := map[string]string{}
	m["e"] = err.Error()
	c.JSON(http.StatusInternalServerError, m) // want `c.JSON sends the error's text to the client`
}

func badEncoded(w http.ResponseWriter, err error) {
	p := details{Title: "failed"}
	p.Detail = err.Error()
	w.WriteHeader(http.StatusInternalServerError)
	_ = json.NewEncoder(w).Encode(p) // want `Encode sends the error's text to the client`
}

// The text isn't in what goes out.
func goodField(w http.ResponseWriter, c *gin.Context, err error) {
	var p details
	p.Title = "failed"
	p.Detail = err.Error()
	http.Error(w, p.Title, http.StatusInternalServerError)

	p.Detail = "try again"
	c.JSON(http.StatusInternalServerError, p)

	p.Detail = err.Error()
	p = details{Title: "failed"}
	c.JSON(http.StatusInternalServerError, p)
}

type job struct{ last string }

func (j *job) goodKept(w http.ResponseWriter, err error) {
	j.last = err.Error()
	http.Error(w, "failed", http.StatusInternalServerError)
}
