package a

import (
	"net/http"

	"github.com/coder/websocket"
)

// Each of these lets in a site that anyone can register.
func open(w http.ResponseWriter, r *http.Request, given []string) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"**"}})        // want `OriginPatterns "\*\*" accepts a site that anyone can register`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*://*"}})     // want `OriginPatterns "\*://\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"https://*"}}) // want `OriginPatterns "https://\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"HTTP://*"}})  // want `OriginPatterns "HTTP://\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"?*"}})        // want `OriginPatterns "\?\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*.*"}})       // want `OriginPatterns "\*\.\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"[a-z]*"}})    // want `OriginPatterns "\[a-z\]\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*.com"}})     // want `OriginPatterns "\*\.com" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*.org"}})     // want `OriginPatterns "\*\.org" accepts`

	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append(given, "*")})                     // want `OriginPatterns "\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append([]string{"*"}, given...)})        // want `OriginPatterns "\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append(given, []string{"a.com", "*"}...)}) // want `OriginPatterns "\*" accepts`
}

func closed(w http.ResponseWriter, r *http.Request, given []string) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{
		"*.example.com", "https://*.example.com", "localhost:*", "chrome-extension://*", "vscode-webview://*", "example.*", "[", "",
	}})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append(given, given...)})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: join(given, "*")})
}

func join(list []string, _ string) []string { return list }
