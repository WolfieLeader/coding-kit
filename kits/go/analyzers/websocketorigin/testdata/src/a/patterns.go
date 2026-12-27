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

	// Any site on some port, and evilexample.com, which anyone can register.
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*:*"}})                  // want `OriginPatterns "\*:\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*:3000"}})               // want `OriginPatterns "\*:3000" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"http://*:8443"}})        // want `OriginPatterns "http://\*:8443" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*example.com"}})         // want `OriginPatterns "\*example\.com" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"https://*my-app.io:*"}}) // want `OriginPatterns "https://\*my-app\.io:\*" accepts`

	// evil-myapp.com, evilexample.co.uk and xexample.com.
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*-myapp.com"}})           // want `OriginPatterns "\*-myapp\.com" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*example.co.uk"}})        // want `OriginPatterns "\*example\.co\.uk" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"https://*-my.com.au:*"}}) // want `OriginPatterns "https://\*-my\.com\.au:\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"?example.com"}})          // want `OriginPatterns "\?example\.com" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"??-example.com"}})        // want `OriginPatterns "\?\?-example\.com" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"?*example.co.uk"}})       // want `OriginPatterns "\?\*example\.co\.uk" accepts`

	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append(given, "*")})                       // want `OriginPatterns "\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append([]string{"*"}, given...)})          // want `OriginPatterns "\*" accepts`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append(given, []string{"a.com", "*"}...)}) // want `OriginPatterns "\*" accepts`
}

func closed(w http.ResponseWriter, r *http.Request, given []string) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{
		"*.example.com", "https://*.example.com", "localhost:*", "chrome-extension://*", "vscode-webview://*", "example.*", "[", "",
		"*.example.com:*", "https://*.example.com:3000", "*-preview.example.com", "*staging.example.com", "[::1]:*", "127.0.0.1:*",
		"*.example.co.uk", "*-preview.example.co.uk", "*staging.example.com.au", "?.example.com", "?-preview.example.com", "app-?.example.com",
	}})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append(given, given...)})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: join(given, "*")})
}

func join(list []string, _ string) []string { return list }
