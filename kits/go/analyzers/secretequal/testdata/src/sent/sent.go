// Package sent compares the same field of two values of one type, one of which a caller sent.
package sent

import (
	"crypto/rand"
	"encoding/json"
	"io"
	"net/http"
)

type Session struct{ Token, Owner string }

type store struct{ all map[string]*Session }

func (s store) Find(id string) (*Session, error) { return s.all[id], nil }

func (s store) Load(r *http.Request, id string) *Session { return s.all[id] }

func decoded(r *http.Request, stored Session) bool {
	var data Session
	if json.NewDecoder(r.Body).Decode(&data) != nil {
		return false
	}

	return data.Token == stored.Token // want "compare secrets in constant time"
}

func inSteps(r *http.Request, stored *Session) bool {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1024))

	data := &Session{}
	if err := dec.Decode(data); err != nil {
		return false
	}
	copied := *data

	return copied.Token == stored.Token // want "compare secrets in constant time"
}

func unmarshaled(r *http.Request, stored Session) bool {
	text, err := io.ReadAll(r.Body)
	if err != nil {
		return false
	}

	var data struct{ Session Session }
	if json.Unmarshal(text, &data) != nil {
		return false
	}

	return data.Session.Token == stored.Token // want "compare secrets in constant time"
}

func literal(r *http.Request, session Session) bool {
	c := Session{Token: r.FormValue("t")}

	return session.Token == c.Token // want "compare secrets in constant time"
}

func assigned(r *http.Request, session Session) bool {
	var c Session
	c.Token = r.Header.Get("X-Token")

	return session.Token == c.Token // want "compare secrets in constant time"
}

func read(r *http.Request) (Session, error) {
	var data Session
	err := json.NewDecoder(r.Body).Decode(&data)

	return data, err
}

func returned(r *http.Request, stored Session) bool {
	data, err := read(r)

	return err == nil && data.Token == stored.Token // want "compare secrets in constant time"
}

func same(data, stored Session) bool {
	return data.Token == stored.Token // want "compare secrets in constant time"
}

func handedOn(r *http.Request, stored Session) bool {
	data, _ := read(r)

	return same(data, stored)
}

// The program's own values, which a request only names.
func rotated(s store, r *http.Request) bool {
	before, err := s.Find(r.PathValue("id"))
	if err != nil {
		return false
	}
	now, err := s.Find(r.PathValue("id"))

	return err == nil && now.Token != before.Token
}

func reloaded(before, now *Session) bool { return now.Token != before.Token }

func (s Session) matches(other Session) bool {
	return s.Token == other.Token // want "compare secrets in constant time"
}

func method(r *http.Request, stored Session) bool {
	data, _ := read(r)

	return data.matches(stored)
}

type wrapper struct{ Current, Last *Session }

func parts(r *http.Request, session Session) bool {
	var w wrapper
	w.Last = &Session{Token: string([]byte(r.FormValue("t")))}
	w.Current = &session

	if w.Current.Token == session.Token {
		return true
	}

	return w.Last.Token == session.Token // want "compare secrets in constant time"
}

func named(body io.Reader) (data []Session, err error) {
	err = json.NewDecoder(body).Decode(&data)

	return
}

func listed(r *http.Request, session Session) bool {
	all, err := named(r.Body)
	if err != nil {
		return false
	}

	for _, one := range all {
		if one.Token == session.Token { // want "compare secrets in constant time"
			return true
		}
	}

	return all[0].Token == session.Token // want "compare secrets in constant time"
}

func positional(r *http.Request, session Session) bool {
	var held any = Session{r.FormValue("t"), "me"}

	return held.(Session).Token == session.Token // want "compare secrets in constant time"
}

// Only the owner comes from the request.
func owned(r *http.Request, session Session, make func() string) bool {
	c := Session{Owner: r.FormValue("owner"), Token: make()}
	c.Owner = r.FormValue("owner")

	return c.Token != session.Token
}

type codec interface {
	DecodeSession(r *http.Request) *Session
	ReadSession(id string) *Session
}

func elsewhere(c codec, r *http.Request, session *Session) bool {
	kept := c.ReadSession(r.FormValue("id"))
	if kept.Token != session.Token {
		return false
	}

	data := c.DecodeSession(r)

	return data.Token == session.Token // want "compare secrets in constant time"
}

type secretConfig struct{ Secret string }

type collection struct {
	AuthToken secretConfig
	Name      string
}

// Both are our own, before and after an update. The Auth of AuthToken says nothing of who sent it.
func refreshed(cached, updated *collection) bool {
	return cached.AuthToken.Secret != updated.AuthToken.Secret
}

func wrongLogin(auth, stored secretConfig) bool {
	return auth.Secret == stored.Secret // want "compare secrets in constant time"
}

type cache map[string]any

func (c cache) SetNX(key string, value any) any { return value }

func (c cache) GetOrSet(key, value string) string { return value }

func newToken(size int) (string, error) { return rand.Text()[:size], nil }

// SetNX answers what was there before, or what it just got: that asks whether this call was the first.
func first(c cache) bool {
	token := rand.Text()

	return c.SetNX("rate", token).(string) != token
}

func firstInSteps(c cache) bool {
	var token string

	token, err := newToken(16)
	if err != nil {
		return false
	}

	lockToken := token
	lockToken = "lock-" + lockToken

	if c.GetOrSet("lock", lockToken) != lockToken {
		return false
	}

	return c.GetOrSet("rate", token) == token
}

// Whoever sends the token is the one who guesses.
func wrongFirst(c cache, r *http.Request, id string) bool {
	token := r.Header.Get("X-Device-Token")

	return c.GetOrSet("device:"+id, token) != token // want "compare secrets in constant time"
}

func wrongFirstGiven(c cache, token string) bool {
	return c.SetNX("rate", token).(string) != token // want "compare secrets in constant time"
}

func wrongFirstLater(c cache, r *http.Request) bool {
	token := rand.Text()
	if sent := r.Header.Get("X-Device-Token"); sent != "" {
		token = sent
	}

	return c.GetOrSet("device", token) != token // want "compare secrets in constant time"
}

func wrongFirstDecoded(c cache, r *http.Request) bool {
	token := rand.Text()
	if json.NewDecoder(r.Body).Decode(&token) != nil {
		return false
	}

	return c.GetOrSet("device", token) != token // want "compare secrets in constant time"
}

func newTokenOf(r *http.Request) string { return r.Header.Get("X-Device-Token") }

func newTokenFrom(text string) string { return text }

func wrongFirstNew(c cache, r *http.Request) bool {
	token, sentToken := newTokenOf(r), newTokenFrom(r.FormValue("token"))

	return c.GetOrSet("device", token) != token || // want "compare secrets in constant time"
		c.GetOrSet("device", sentToken) != sentToken // want "compare secrets in constant time"
}

func (c cache) Lookup(id string) string { return id }

func wrongLookup(c cache, id, token string) bool {
	return c.Lookup(id) != token // want "compare secrets in constant time"
}
