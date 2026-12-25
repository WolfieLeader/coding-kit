package a

import (
	"encoding/json/v2"
	"net/http"
)

type Both struct {
	ID           string `json:"id"`
	Password     string `json:"password"`
	PasswordHash string `json:"password_hash"`
}

type Couple struct {
	First  Both `json:"first"`
	Second Both `json:"second"`
}

func badHalf(w http.ResponseWriter, u Both, pair Couple) {
	u.Password = ""
	json.MarshalWrite(w, u) // want `sends the field PasswordHash`

	pair.First.Password, pair.First.PasswordHash = "", ""
	json.MarshalWrite(w, pair) // want `sends the field Password`
}

func badOther(w http.ResponseWriter, in, account User, s, other *holder) {
	in.Password = ""
	json.MarshalWrite(w, account) // want `sends the field Password`

	in.Sanitize()
	json.MarshalWrite(w, &account) // want `sends the field Password`

	in = sanitize(account)
	json.MarshalWrite(w, map[string]any{"in": in, "account": account}) // want `sends the field Password`

	other.user.Password = ""
	json.MarshalWrite(w, s.user) // want `sends the field Password`

	s.old.Password = ""
	json.MarshalWrite(w, s.user) // want `sends the field Password`
}

type holder struct{ user, old User }

// Each user of the loop is a copy.
func badCopies(w http.ResponseWriter, users []User) {
	for _, u := range users {
		u.Password = ""
	}
	json.MarshalWrite(w, users) // want `sends the field Password`
}

type Outside User

func goodCleared2(w http.ResponseWriter, u Both, pair Couple, s *holder, admin, whole Admin) {
	u.Password = ""
	u.PasswordHash = ""
	json.MarshalWrite(w, u)
	json.MarshalWrite(w, map[string]any{"user": &u})

	pair.First = redactBoth(pair.First)
	pair.Second.Password, pair.Second.PasswordHash = "", ""
	json.MarshalWrite(w, pair)
	json.MarshalWrite(w, pair.First)

	s.user.Password = ""
	json.MarshalWrite(w, s.user)
	json.MarshalWrite(w, Outside(s.user))

	admin.User.Password = ""
	json.MarshalWrite(w, admin)

	whole.User = sanitize(whole.User)
	json.MarshalWrite(w, whole)
}

func redactBoth(b Both) Both { return Both{ID: b.ID} }

func goodPointers(w http.ResponseWriter, users []*User, list []User, byID map[string]*User, u User) {
	for _, each := range users {
		each.Password = ""
	}
	json.MarshalWrite(w, users)

	for i := range list {
		each := &list[i]
		each.Password = ""
	}
	json.MarshalWrite(w, list)

	for _, each := range byID {
		each.Sanitize()
	}
	json.MarshalWrite(w, byID)

	byID["me"].Password = ""
	json.MarshalWrite(w, byID)

	pointer := &u
	pointer.Password = ""
	json.MarshalWrite(w, u)
}

func goodCopied(w http.ResponseWriter, users []User) {
	out := make([]User, 0, len(users))
	for _, u := range users {
		u.Password = ""
		out = append(out, u)
	}
	json.MarshalWrite(w, out)
}

// The helper clears it, so its callers don't have to.
func writeClean(w http.ResponseWriter, u User) {
	u.Password = ""
	json.MarshalWrite(w, u)
}

func goodHelper(w http.ResponseWriter, u User) { writeClean(w, u) }

func (server) send(w http.ResponseWriter, v any) { json.MarshalWrite(w, v) }

func (*server) sendText(text string, w http.ResponseWriter) { w.Write([]byte(text)) }

func badExpression(s *server, w http.ResponseWriter, u User, apiKey string, data []byte) {
	server.send(*s, w, u)                        // want `sends the field Password`
	(*server).send(s, w, u)                      // want `sends the field Password`
	(*server).sendText(s, apiKey, w)             // want `apiKey is the whole answer`
	http.ResponseWriter.Write(w, []byte(apiKey)) // want `apiKey is the whole answer`
}

func goodExpression(s *server, w http.ResponseWriter, u User) {
	(*server).send(s, w, u.ID)
	(*server).sendText(s, "ok", w)
}

func goodPutBack(w http.ResponseWriter, users, others []User, u User, s *holder) {
	for i, each := range users {
		each.Password = ""
		users[i] = each
	}
	json.MarshalWrite(w, users)

	for i := range others {
		each := others[i]
		each.Password = ""
		others[i] = each
	}
	json.MarshalWrite(w, others)

	u = User{ID: u.ID}
	json.MarshalWrite(w, u)

	s.user = User{ID: s.user.ID}
	json.MarshalWrite(w, s.user)
}

func badPutBack(w http.ResponseWriter, users []User, u User) {
	for i := range users {
		each := users[i]
		each.ID = "x"
		users[i] = each
	}
	json.MarshalWrite(w, users) // want `sends the field Password`

	each := users[0]
	users[0] = each
	json.MarshalWrite(w, each) // want `sends the field Password`

	u = User{}
	u, _ = find()
	json.MarshalWrite(w, u) // want `sends the field Password`

	again := User{}
	again = User{}
	again = users[0]
	json.MarshalWrite(w, again) // want `sends the field Password`
}

var shared struct{ Admin User }

func goodShared(w http.ResponseWriter) {
	shared.Admin.Password = ""
	json.MarshalWrite(w, shared.Admin)
	json.MarshalWrite(w, shared)
}
