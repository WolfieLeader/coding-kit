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
		"last_password":       {true, true},
		"server_email":        {false, true},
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

func TestPassword(t *testing.T) {
	t.Parallel()

	for name, want := range map[string]bool{
		"password": true, "newPassword": true, "db.passwd": true, "token": false, "password_hash": false, "has_password": false, "": false,
	} {
		if got := sensitive.Password(name); got != want {
			t.Errorf("Password(%q) = %v, want %v", name, got, want)
		}
	}
}

func TestPasswordHash(t *testing.T) {
	t.Parallel()

	for name, want := range map[string]bool{
		"password_hash": true, "user.passwordHash": true, "hashedPassword": true, "passwordhash": true, "hashPassword": true,
		"commit_hash": false, "hash": false, "password": false, "has_password_hash": false, "password_hash_algorithm": false, "": false,
	} {
		if got := sensitive.PasswordHash(name); got != want {
			t.Errorf("PasswordHash(%q) = %v, want %v", name, got, want)
		}
	}
}
