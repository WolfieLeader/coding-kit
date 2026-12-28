# secretequal

Compare a secret in constant time.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

`==` and `bytes.Equal` stop at the first byte that differs, so the time they take tells an attacker how much of a guess was right.

## ❌ Bad

```go
func check(password, stored string) bool {
	return password == stored
}
```

```go
import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
)

func verify(message, sent, key []byte) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(message)

	return bytes.Equal(sent, mac.Sum(nil))
}
```

## ✅ Good

```go
import (
	"crypto/hmac"
	"crypto/sha256"
)

func verify(message, sent, key []byte) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(message)

	return hmac.Equal(sent, mac.Sum(nil))
}
```

## Details

A secret compared with `==`, `!=`, `bytes.Equal` or `strings.EqualFold`, in a `switch`, or looked for with `slices.Contains` or `slices.Index`, which stop at the first differing byte and leak timing (use `subtle.ConstantTimeCompare` or `hmac.Equal`). A secret is text or bytes in a name with a whole word `secret`, `token`, `password`, `passwd`, `signature`, `hmac`, `apikey`, `accesskey` or `privatekey` (words split at `_` and case changes: `apiToken`, `auth_token`, `APIKey`), also with a number at the end (`token2`), or a name that ends in a code that signs someone in (`otp`, `otpCode`, `passcode`, `resetCode`, `verificationCode`; a `statusCode` opens nothing). In a file that a guess can reach, so is an item of a list with the plural of such a name (`tokens[0]`, `slices.Contains(tokens, given)`) or of a list that holds one (`[]string{token}`); looking for a secret's name (`slices.Contains(secrets, secretName)`) passes, and so do a list that `strings.Split` or `strings.Fields` cut from a text (but not from an environment variable that holds secrets: `strings.Split(os.Getenv("API_TOKENS"), ",")`, also with `os.LookupEnv`), and a map, which looks up a hash. An HMAC's `Sum` (from `hmac.New`), or a variable set from one, is a secret too, also through `hex`/`base64` `EncodeToString`, `string(...)` and a constant prefix (`"sha256="+…`); a plain hash's `Sum` is a checksum and passes. So is a text around a secret, also in a variable of another name: `"Bearer "+cfg.Token`, `fmt.Sprintf("Token %s", cfg.Token)`, `strings.ToLower(cfg.Token)` and `os.Getenv("ADMIN_TOKEN")`. Order (`strings.Compare(token, other) < 0`), other plurals (`formatTokens`, `maxTokens`), page cursors (`nextPageToken`, `NextToken`), labels (`secretName`, `tokenType`, `APIKeyID`), settings and counts about a secret (`tokenUsage`, `tokenEndpoint`, `apiKeyEnv`, `TOKEN_FILE`), token hashes (`tokenHash`), a digest that a `Hash…` function makes of one value, `token` and `signature` in a file that imports neither a server package nor `crypto/hmac` or `crypto/subtle` (a lexer has tokens too, but no `resetToken`), two fields of one value (`r.Password != r.PasswordConfirm`), a password and its confirmation in two variables (`password != confirm`, `userPassword != confirmPassword`, `password1 != password2`, but not `dbPassword != confirmPassword`), one field of two values both named as stored (`row.Token != current.Token`), two or more fields of a value and its older copy in one condition (`a.Token != old.Token || a.Name != old.Name`, which asks whether anything changed), a bare `token` under `strings.EqualFold` or in a loop over `strings.Split(r.Header.Get(…), ",")` (a word of a header), constants and test files are skipped.
