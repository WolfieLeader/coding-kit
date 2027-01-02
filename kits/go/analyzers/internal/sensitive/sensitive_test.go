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

func TestCore(t *testing.T) {
	t.Parallel()

	for name, want := range map[string]string{
		"token": "token", "token2": "token", "api_key_2": "api_key", "tokenBytes": "token", "signatureHexHeader": "signature", "secretB64": "secret",
		"authHeader": "auth_header", "tokenFromEnv": "token", "passwordToCheck": "password", "fromToken": "from_token", "tokenCount": "token_count", "value": "value",
		"2": "", "": "", "_": "_",
		// A joining word in the middle of a name that holds the secret at its end, and one that nothing follows.
		"signInToken": "sign_in_token", "linkedInClientSecret": "linked_in_client_secret", "optInToken": "opt_in_token",
		"proofOfPossessionToken": "proof_of_possession_token", "signInTokenFromEnv": "sign_in_token", "tokenIn": "token_in", "token_from": "token_from",
		"tokenToId": "token_to_id",
		// Which one of two it is, and how old.
		"secretCurrent": "secret", "secretPrevious": "secret", "apiKeyProd": "api_key", "tokenSupplied": "token", "passwordOld": "password",
		// A variable that holds it, and what the program made to compare with.
		"secretVal": "secret", "tokenVal": "token", "tokenBuf": "token", "tokenHdr": "token", "signatureComputed": "signature", "hmacComputed": "hmac",
		"passwordUtf8": "password", "secretKeyBase": "secret_key", "tokenBase": "token_base", "tokenA": "token_a",
	} {
		if got := sensitive.Core(name, sensitive.Secret); got != want {
			t.Errorf("Core(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestLoginCode(t *testing.T) {
	t.Parallel()

	for name, want := range map[string]bool{
		"otp": true, "userPin": true, "pinCode": true, "smsCode": true, "backup_code": true, "statusCode": false, "spin": false, "hasUserPin": false, "": false,
		// A leg of a chip, and a stock.
		"pin": false, "gpioPin": false, "securityCode": false,
	} {
		if got := sensitive.LoginCode(name); got != want {
			t.Errorf("LoginCode(%q) = %v, want %v", name, got, want)
		}
	}
}

func TestPickedHash(t *testing.T) {
	t.Parallel()

	for name, want := range map[string]bool{
		"password_hash": true, "pinHash": true, "hashedPin": true, "passwordDigest": true, "tokenHash": false, "hash": false, "hasPinHash": false, "": false,
	} {
		if got := sensitive.PickedHash(name); got != want {
			t.Errorf("PickedHash(%q) = %v, want %v", name, got, want)
		}
	}
}
