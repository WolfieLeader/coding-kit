package routes_test

import (
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// These tests prove the helpers of abuse_test.go, and stay in the kit: a
// service doesn't copy them.

// crowd is how many requests come at once.
const crowd = 20

// bank is a service with one mistake, or none.
type bank struct {
	hole string
	// everyone waits here with "race", so that all have read the balance
	// before the first writes it.
	everyone sync.WaitGroup

	mu       sync.Mutex
	tries    map[string]int
	hasPaper bool
	balance  float64
}

func newBank(hole string) http.Handler {
	b := &bank{hole: hole, tries: map[string]int{}, hasPaper: true, balance: 1}
	b.everyone.Add(crowd)

	mux := http.NewServeMux()
	mux.HandleFunc("/invoices/1", b.invoice)
	mux.HandleFunc("POST /sign-in", b.signIn)
	mux.HandleFunc("POST /pay", b.pay)

	return mux
}

func (b *bank) invoice(w http.ResponseWriter, r *http.Request) {
	c, err := r.Cookie("session")
	isOwner := err == nil && c.Value == "alice"

	if !b.hasPaper || (!isOwner && b.hole != "any caller") {
		w.WriteHeader(http.StatusNotFound)
		return
	}

	if r.Method == http.MethodDelete && !isOwner {
		b.hasPaper = false
	}

	w.WriteHeader(http.StatusOK)
}

func (b *bank) signIn(w http.ResponseWriter, r *http.Request) {
	email := r.URL.Query().Get("email")
	key := email

	if b.hole == "address limit" {
		key = r.RemoteAddr
	}

	b.tries[key]++

	switch {
	case b.tries[key] > 5 && b.hole != "no limit":
		w.WriteHeader(http.StatusTooManyRequests)
	case email == "alice@example.com" || b.hole == "":
		http.Error(w, "Wrong email or password", http.StatusUnauthorized)
	case b.hole == "telling status":
		http.Error(w, "Wrong email or password", http.StatusNotFound)
	default:
		http.Error(w, "No such account", http.StatusUnauthorized)
	}
}

func (b *bank) pay(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)

	amount, err := strconv.ParseFloat(string(body), 64)
	if cents := amount * 100; b.hole != "any amount" && (err != nil || cents < 1 || cents != math.Trunc(cents) || cents > 1<<53) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	if b.hole != "race" {
		b.mu.Lock()
		defer b.mu.Unlock()
	}

	isEnough := b.hole == "any amount" || b.balance >= amount

	if b.hole == "race" {
		b.everyone.Done()
		b.everyone.Wait()
		b.mu.Lock()
		defer b.mu.Unlock()
	}

	if !isEnough {
		w.WriteHeader(http.StatusConflict)
		return
	}

	b.balance -= amount
	w.WriteHeader(http.StatusCreated)
}

func session(name string) func(*http.Request) {
	return func(r *http.Request) { r.AddCookie(&http.Cookie{Name: "session", Value: name}) }
}

func TestAbuse(t *testing.T) {
	t.Parallel()

	send := func(method, target, body string) func() *http.Request {
		return func() *http.Request {
			return httptest.NewRequestWithContext(t.Context(), method, target, strings.NewReader(body))
		}
	}
	pay := func(amount string) *http.Request { return send(http.MethodPost, "/pay", amount)() }
	signInAs := func(email string) func() *http.Request { return send(http.MethodPost, "/sign-in?email="+email, "") }
	records := map[string]func() *http.Request{
		"DELETE /invoices/1": send(http.MethodDelete, "/invoices/1", ""),
		"GET /invoices/1":    send(http.MethodGet, "/invoices/1", ""),
	}

	stranger := func(h http.Handler) []string {
		return strangerProblems(h, records, session("alice"), session("bob"))
	}
	guess := func(h http.Handler) []string { return guessProblems(h, signInAs("alice@example.com"), 20) }
	telling := func(h http.Handler) []string {
		return tellingProblems(h, signInAs("alice@example.com")(), signInAs("nobody@example.com")())
	}
	amount := func(h http.Handler) []string { return amountProblems(h, pay, noAmounts) }
	race := func(h http.Handler) []string {
		return raceProblems(h, func() *http.Request { return pay("1") }, crowd)
	}

	for _, tt := range []struct {
		name  string
		check func(http.Handler) []string
		hole  string
		want  []string
	}{
		{name: "stranger", check: stranger, hole: "any caller", want: []string{
			"DELETE /invoices/1: answers 200 to a stranger, not 404",
			"DELETE /invoices/1: answers 404 to its owner. Send what the owner may do",
			"GET /invoices/1: answers 404 to its owner. Send what the owner may do",
		}},
		{name: "guess", check: guess, hole: "no limit", want: []string{"answers 20 wrong passwords for one account, and never 429"}},
		{name: "guess", check: guess, hole: "address limit", want: []string{"answers 20 wrong passwords for one account, and never 429"}},
		{name: "telling", check: telling, hole: "telling status", want: []string{"the status says who has an account: Unauthorized | Not Found"}},
		{name: "telling", check: telling, hole: "telling body", want: []string{"the body says who has an account: Wrong email or password\n | No such account\n"}},
		{name: "amount", check: amount, hole: "any amount", want: []string{
			"answers 201 to -1, not 400", "answers 201 to -0.01, not 400", "answers 201 to 0.001, not 400", "answers 201 to 1e21, not 400",
		}},
		{name: "race", check: race, hole: "race", want: []string{"20 of 20 requests at once got through, not 1"}},
	} {
		t.Run(tt.name+" with "+tt.hole, func(t *testing.T) {
			t.Parallel()

			if got := tt.check(newBank("")); len(got) > 0 {
				t.Errorf("a service that holds: %q", got)
			}

			if got := tt.check(newBank(tt.hole)); !slices.Equal(got, tt.want) {
				t.Errorf("got %q, want %q", got, tt.want)
			}
		})
	}

	// A test that asks for something nobody may do proves nothing, so it fails.
	if got := strangerProblems(newBank(""), records, session("bob"), session("bob")); len(got) != 2 {
		t.Errorf("records of nobody: %q", got)
	}

	if got := raceProblems(newBank(""), func() *http.Request { return pay("-1") }, crowd); len(got) != 1 {
		t.Errorf("a race that nobody can win: %q", got)
	}
}
