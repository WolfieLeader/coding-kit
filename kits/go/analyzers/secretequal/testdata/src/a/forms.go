package a

import (
	"fmt"
	"hash"
	"net/http"
)

type session struct{ Token, Refresh string }

func current() session  { return session{} }
func received() session { return session{} }

func badSprintf(r *http.Request, cfg config) bool {
	return r.Header.Get("Authorization") == fmt.Sprintf("Bearer %s", cfg.APIKey) // want "compare secrets in constant time"
}

func badHeld(r *http.Request, cfg config) bool {
	want := "Bearer " + cfg.APIKey

	return r.Header.Get("Authorization") == want // want "compare secrets in constant time"
}

func badCalls(got session) bool {
	return current().Token == got.Token // want "compare secrets in constant time"
}

func goodSums(sums []hash.Hash, given string) bool {
	return string(sums[0].Sum(nil)) == given
}

func asked(last, tok session, isNew bool) bool {
	return (tok.Token != last.Token) == isNew // want "compare secrets in constant time"
}
