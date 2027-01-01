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

```go
import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
)

func sign(message, key []byte) string {
	mac := hmac.New(sha256.New, key)
	mac.Write(message)

	return hex.EncodeToString(mac.Sum(nil))
}

func isFromPartner(r *http.Request, message, key []byte) bool {
	return r.Header.Get("X-Partner-Sig") == sign(message, key)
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

A secret compared with `==`, `!=`, `bytes.Equal` or `strings.EqualFold`, in a `switch`, or looked for with `slices.Contains` or `slices.Index`, which stop at the first differing byte and leak timing (use `subtle.ConstantTimeCompare` or `hmac.Equal`). A secret is text or bytes in a name that ends in one: `secret`, `token`, `password`, `signature`, `hmac`, `apiKey`, `accessKey`, `privateKey`, `signingKey`, `encryptionKey`, `jwt`, `bearer`, `authorization`, `cookie`, `cardNumber` or `ssn` (words split at `_` and case changes: `apiToken`, `auth_token`, `APIKey`). After it may come a number (`token2`), its form, what holds it or which one of two it is (`tokenBytes`, `secretHex`, `tokenBuf`, `secretCurrent`), and where it is from (`tokenFromHeader`). `signInToken` is a token too: a joining word counts only after a secret. Any other word after it makes a fact about the secret: `secretName`, `tokenExpiry`, `passwordPolicy`. So is a name that ends in a code that signs someone in (`otp`, `otpCode`, `passcode`, `mfaCode`, `userPin`, `resetCode`; a `statusCode` opens nothing, a bare `pin` is as likely a leg of a chip, and a `securityCode` that of a stock), and one for the hash of a signature, a password or a PIN (`hashedPin`). In a file that a guess can reach, so is an item of a list with the plural of such a name (`tokens[0]`, `slices.Contains(tokens, given)`) or of a list that holds one (`[]string{token}`); looking for a secret's name (`slices.Contains(secrets, secretName)`) passes, and so do a list that `strings.Split` or `strings.Fields` cut from a text (but not from an environment variable that holds secrets: `strings.Split(os.Getenv("API_TOKENS"), ",")`, also with `os.LookupEnv`), and a map, which looks up a hash. An HMAC's `Sum` (from `hmac.New`), or a variable set from one, is a secret too, also through more variables, `hex`/`base64` `EncodeToString`, `string(...)`, `fmt.Sprintf("sha256=%x", …)`, also with more in the text (`"%s=%x"`), `strings.ToUpper` and `strings.ToLower`, and a constant prefix (`"sha256="+…`), one in another; a function of the package that returns such a sum, also beside an error (`expected := signPayload(body)`), makes one too, unless its name starts with `Hash` or ends in `ID` or `Key` (`rowKey`, but not `accessKey`), whose result finds a row. A plain hash's `Sum` is a checksum and passes. What `Expose()` returns of the kit's [`redacted.Secret`](../../templates/redacted) is a secret whatever its name, and so is a variable that holds it. So is a text around a secret, also in a variable of another name: `"Bearer "+cfg.Token`, `fmt.Sprintf("Token %s", cfg.Token)`, `strings.ToLower(cfg.Token)` and `os.Getenv("ADMIN_TOKEN")`. Order (`strings.Compare(token, other) < 0`), other plurals (`formatTokens`, `maxTokens`), page cursors (`nextPageToken`, `NextToken`), token hashes (`tokenHash`), masked and encrypted values (`maskedToken`), what a call such as `SetNX` or `LoadOrStore` answers about a value that the same function made up (`token := rand.Text()`, and then `store.SetNX(key, token) != token`; a `token` from a parameter or a header is a guess, and reported), a digest that a `Hash…` function makes of one value, `token`, `signature` and `cookie` in a file that imports neither a server package nor `crypto/hmac` or `crypto/subtle` (a lexer has tokens too, but no `resetToken`), two fields of one value (`r.Password != r.PasswordConfirm`), a password and its confirmation in two variables (`password != confirm`, `userPassword != confirmPassword`, `password1 != password2`, but not `dbPassword != confirmPassword`), one field of two values both named as stored (`row.Token != current.Token`) or of one struct type (`cluster.Token != updated.Token`, which asks whether it changed, unless a name such as `req`, `given` or `received` says that a caller sent one, or one comes from a request: decoded from its body, as in `json.NewDecoder(r.Body).Decode(&data)`, or built from it, as in `Session{Token: r.FormValue("t")}`, also in another function of the package), two or more fields of a value and its older copy in one condition (`a.Token != old.Token || a.Name != old.Name`, which asks whether anything changed), a bare `token` under `strings.EqualFold` or in a loop over `strings.Split(r.Header.Get(…), ",")` (a word of a header), constants and test files are skipped.
