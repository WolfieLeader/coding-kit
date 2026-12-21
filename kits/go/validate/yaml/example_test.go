package yaml_test

import (
	"fmt"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate/yaml"
)

func Example() {
	type Server struct {
		Host string `json:"host" validate:"hostname"`
		Port int    `json:"port" validate:"min=1,max=65535"`
	}
	v := validator.New(validator.WithRequiredStructEnabled())
	for _, doc := range []string{
		"host: api.example.com\nport: 8080\n",
		"host: api.example.com\nport: 0\n",
		"host: api.example.com\n",
		"host: api.example.com\nport: 8080\nport: 8081\n",
	} {
		server, err := yaml.Parse[Server](v, []byte(doc))
		fmt.Println(server, err)
	}
	// Output:
	// {api.example.com 8080} <nil>
	// { 0} validate: /port min=1
	// { 0} validate: /port required
	// { 0} validate: (body) malformed
}
