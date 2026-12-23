package sensitive_test

import (
	"testing"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/sensitive"
)

func TestNames(t *testing.T) {
	t.Parallel()

	for name, want := range map[string]struct{ secret, personal bool }{
		"authToken":           {true, true},
		"x-api-key":           {true, true},
		"token":               {true, true},
		"tokenValue":          {true, true},
		"user.email":          {false, true},
		"phone_number":        {false, true},
		"client.address":      {false, true},
		"ip":                  {false, true},
		"token_count":         {false, false},
		"next_page_token":     {false, false},
		"time_to_first_token": {false, false},
		"hasPassword":         {false, false},
		"hashed_email":        {false, false},
		"email.verified":      {false, false},
		"server.ip_address":   {false, false},
		"zip":                 {false, false},
		"value":               {false, false},
		"":                    {false, false},
	} {
		if got := sensitive.Secret(name); got != want.secret {
			t.Errorf("Secret(%q) = %v, want %v", name, got, want.secret)
		}

		if got := sensitive.PersonalData(name); got != want.personal {
			t.Errorf("PersonalData(%q) = %v, want %v", name, got, want.personal)
		}
	}
}
