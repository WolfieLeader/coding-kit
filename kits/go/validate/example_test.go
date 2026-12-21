package validate_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
	"github.com/go-playground/validator/v10"
)

type CreateUser struct {
	Email string  `json:"email" validate:"email"`
	Name  string  `json:"name"  validate:"min=1,max=100"`
	Admin bool    `json:"admin"`
	Team  *string `json:"team"`
}

func Example() {
	v := validator.New(validator.WithRequiredStructEnabled())
	handler := func(w http.ResponseWriter, r *http.Request) {
		in, err := validate.Decode[CreateUser](v, w, r)
		if err != nil {
			validate.WriteError(w, err)

			return
		}
		fmt.Fprintf(w, "created %s", in.Name)
	}

	for _, body := range []string{
		`{"email":"ada@example.com","name":"Ada","admin":false}`,
		`{"email":"ada@example.com","name":"Ada"}`,
		`{"email":"not-an-email","name":"","admin":false}`,
		`{"email":"ada@example.com","name":"Ada","admin":true,"role":"root"}`,
	} {
		r := httptest.NewRequest(http.MethodPost, "/users", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler(w, r)
		fmt.Println(w.Code, w.Body.String())
	}
	// Output:
	// 200 created Ada
	// 400 {"title":"Bad Request","status":400,"issues":[{"path":"/admin","code":"required"}]}
	// 400 {"title":"Bad Request","status":400,"issues":[{"path":"/email","code":"email"},{"path":"/name","code":"min","param":"1"}]}
	// 400 {"title":"Bad Request","status":400,"issues":[{"path":"","code":"unknown_key"}]}
}

func ExampleParseXML() {
	type Order struct {
		ID   int      `json:"id"`
		Tags []string `json:"tags" validate:"max=2"`
	}
	v := validator.New(validator.WithRequiredStructEnabled())
	for _, doc := range []string{
		`<order id="7"><tags>new</tags><tags>gift</tags></order>`,
		`<order><id>seven</id><tags>new</tags></order>`,
		`<order id="7"><id>8</id><tags>new</tags></order>`,
		`<order id="7"><tags>a</tags><tags>b</tags><tags>c</tags></order>`,
	} {
		order, err := validate.ParseXML[Order](v, []byte(doc))
		fmt.Println(order, err)
	}
	// Output:
	// {7 [new gift]} <nil>
	// {0 []} validate: /id invalid_type
	// {0 []} validate: /id duplicate_key
	// {0 []} validate: /tags max=2
}
