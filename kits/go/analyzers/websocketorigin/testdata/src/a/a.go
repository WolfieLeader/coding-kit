package a

import (
	"net/http"

	"github.com/coder/websocket"
)

const skip = true

func handlers(w http.ResponseWriter, r *http.Request, flag bool) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true}) // want `InsecureSkipVerify turns off`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: skip}) // want `InsecureSkipVerify turns off`

	var opts websocket.AcceptOptions
	opts.InsecureSkipVerify = true // want `InsecureSkipVerify turns off`
	_, _ = websocket.Accept(w, r, &opts)

	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"app.example.com", "*"}}) // want `OriginPatterns "\*" accepts every origin`

	// The same-origin default, an allowlist, an explicit false and a value
	// read at run time pass.
	_, _ = websocket.Accept(w, r, nil)
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"app.example.com", "*.example.com"}})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: false})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: flag})
}

// A field of the same name on another type passes.
type local struct{ InsecureSkipVerify bool }

var _ = local{InsecureSkipVerify: true}
