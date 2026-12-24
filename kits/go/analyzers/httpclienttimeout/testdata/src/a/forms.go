package a

import (
	"net/http"
	"time"
)

// A literal without field names writes every field, so the zero is a choice.
var (
	unnamed        = http.Client{nil, nil, nil, 5 * time.Second}
	unnamedAndOpen = http.Client{nil, nil, nil, 0}
)

type holder struct {
	client *http.Client
	open   *http.Client
}

func setLater() {
	var declared = &http.Client{}
	declared.Timeout = time.Second

	client, tries := &http.Client{}, 3
	client.Timeout = time.Duration(tries) * time.Second

	a := holder{
		client: &http.Client{},
		open:   &http.Client{}, // want "http.Client literal has no Timeout"
	}
	a.client.Timeout = time.Second
	a.client = &http.Client{} // want "http.Client literal has no Timeout"

	var b holder
	b.open = &http.Client{}
	b.open.Timeout = time.Second
}

// A limit that another function sets is not on every holder.
func newHolder(limit time.Duration) *holder {
	h := &holder{client: &http.Client{}} // want "http.Client literal has no Timeout"
	if limit > 0 {
		h.setLimit(limit)
	}

	return h
}

func handedOn() (*holder, map[string]*http.Client) {
	return &holder{client: &http.Client{}}, map[string]*http.Client{"billing": {}} // want "http.Client literal has no Timeout" "http.Client literal has no Timeout"
}

func (h *holder) setLimit(limit time.Duration) { h.client.Timeout = limit }

func setOnAnother() {
	client, other := &http.Client{}, &http.Client{} // want "http.Client literal has no Timeout"
	other.Timeout = time.Second

	var first, second = http.Client{}, http.Client{} // want "http.Client literal has no Timeout"
	first.Timeout = time.Second

	_, _ = client, second
}

func use(*http.Client) {}

func shared() *http.Client { return nil }

func kept(clients []*http.Client, byName map[string]*http.Client) {
	clients[0] = &http.Client{}        // want "http.Client literal has no Timeout"
	byName["billing"] = &http.Client{} // want "http.Client literal has no Timeout"
	*clients[1] = http.Client{}        // want "http.Client literal has no Timeout"

	kept([]*http.Client{{}}, nil) // want "http.Client literal has no Timeout"
	use(&http.Client{})           // want "http.Client literal has no Timeout"
	use(new(*clients[0]))
	use(new(*shared()))

	var _ http.Client
}

type server struct{ Timeout time.Duration }

func others(clients []*http.Client, byName map[string]*server) {
	clients[0].Timeout = time.Second
	byName["api"].Timeout = time.Second

	var ready http.Client = http.Client{Timeout: time.Second}

	var count int

	_, _ = ready, count
}
