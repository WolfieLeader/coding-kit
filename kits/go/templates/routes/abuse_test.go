package routes_test

import (
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
)

// The helpers below test what only the running service knows, and no linter
// can see. Copy this file as it is, and call them from a test of your own,
// with the handler that main serves. Each returns a line for each problem.
//
// A request can be sent once, so each helper takes a function that makes one.

// strangerProblems asks for the records of one customer as another. The
// records have a request for each route with an ID in it, and signIn puts the
// session of a customer on a request.
func strangerProblems(handler http.Handler, records map[string]func() *http.Request, owner, stranger func(*http.Request)) []string {
	var problems []string

	for _, name := range slices.Sorted(maps.Keys(records)) {
		asked := records[name]()
		stranger(asked)

		if status := ask(handler, asked).Code; status != http.StatusForbidden && status != http.StatusNotFound {
			problems = append(problems, fmt.Sprintf("%s: answers %d to a stranger, not 404", name, status))
		}

		// After the stranger, so a record that the stranger deleted shows too.
		own := records[name]()
		owner(own)

		if status := ask(handler, own).Code; !isOK(status) {
			problems = append(problems, fmt.Sprintf("%s: answers %d to its owner. Send what the owner may do", name, status))
		}
	}

	return problems
}

// guessProblems sends one wrong password for one account after another, up to
// the most that a person would. Each comes from another address, as those of a
// caller with many machines do, so only a limit for the account stops them.
func guessProblems(handler http.Handler, attempt func() *http.Request, most int) []string {
	for i := range most {
		address := fmt.Sprintf("203.0.113.%d", i%250+1)
		r := attempt()
		r.RemoteAddr = address + ":50000"
		r.Header.Set("X-Forwarded-For", address)

		if ask(handler, r).Code == http.StatusTooManyRequests {
			return nil
		}
	}

	return []string{fmt.Sprintf("answers %d wrong passwords for one account, and never 429", most)}
}

// tellingProblems compares the answers to a wrong password for an account that
// is there and for one that isn't. The time tells too, and isn't measured
// here: hash the password in both cases.
func tellingProblems(handler http.Handler, known, unknown *http.Request) []string {
	there, missing := ask(handler, known), ask(handler, unknown)

	var problems []string

	for _, part := range []struct{ name, there, missing string }{
		{"status", http.StatusText(there.Code), http.StatusText(missing.Code)},
		{"body", there.Body.String(), missing.Body.String()},
		{"headers", headerNames(there), headerNames(missing)},
	} {
		if part.there != part.missing {
			problems = append(problems, fmt.Sprintf("the %s says who has an account: %s | %s", part.name, part.there, part.missing))
		}
	}

	return problems
}

// noAmounts are less than nothing, a part of the smallest coin, and more than
// a number holds exactly, as they are written in JSON.
var noAmounts = []string{"-1", "-0.01", "0.001", "1e21"}

// amountProblems pays amounts that make no sense, such as noAmounts. The
// service has to take 1, or a refusal says nothing about the amount.
func amountProblems(handler http.Handler, pay func(amount string) *http.Request, refused []string) []string {
	var problems []string

	for _, amount := range refused {
		if status := ask(handler, pay(amount)).Code; status != http.StatusBadRequest && status != http.StatusUnprocessableEntity {
			problems = append(problems, fmt.Sprintf("answers %d to %s, not 400", status, amount))
		}
	}

	if status := ask(handler, pay("1")).Code; !isOK(status) {
		problems = append(problems, fmt.Sprintf("answers %d to 1. Send what the service takes", status))
	}

	return problems
}

// raceProblems sends many requests at once, of which one may succeed: a
// coupon, the last seat, a payment of the whole balance. Run it on the real
// database, whose locks and transactions decide it.
func raceProblems(handler http.Handler, request func() *http.Request, count int) []string {
	statuses := make([]int, count)
	start := make(chan struct{})

	var all sync.WaitGroup

	for i := range count {
		r := request()

		all.Go(func() {
			<-start

			statuses[i] = ask(handler, r).Code
		})
	}

	close(start)
	all.Wait()

	won := 0

	for _, status := range statuses {
		if isOK(status) {
			won++
		}
	}

	if won == 1 {
		return nil
	}

	return []string{fmt.Sprintf("%d of %d requests at once got through, not 1", won, count)}
}

func ask(handler http.Handler, r *http.Request) *httptest.ResponseRecorder {
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, r)

	return res
}

func isOK(status int) bool { return status >= 200 && status < 300 }

func headerNames(res *httptest.ResponseRecorder) string {
	return strings.Join(slices.Sorted(maps.Keys(res.Header())), ", ")
}
