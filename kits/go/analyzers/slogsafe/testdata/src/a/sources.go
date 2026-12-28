package a

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
)

type settings struct {
	Password, Name, signingKeyPEM, certPEM string
}

type said map[string]any

func (said) LogValue() slog.Value { return slog.StringValue("said") }

func badNames(password string, apiKey []byte, cfg settings, passwordHash string) {
	slog.Info("login", "value", password)         // want "logging a field named for a secret"
	slog.Info("login", "value", string(apiKey))   // want "logging a field named for a secret"
	slog.Info("login", "value", cfg.Password)     // want "logging a field named for a secret"
	slog.Info("login", slog.Any("value", apiKey)) // want "logging a field named for a secret"
	slog.Info("login", "value", passwordHash)     // want "logging the hash of a password"

	text := password
	slog.Info("login", "value", text) // want "logging a field named for a secret"

	var again = text
	slog.Info("login", "value", again) // want "logging a field named for a secret"
}

func badCodes(code string, cfg settings, resetCode string) {
	slog.Info("sent", "otp_code", code)             // want "logging a field named for a secret"
	slog.Info("sent", "value", resetCode)           // want "logging a field named for a secret"
	slog.Info("loaded", "key_pem", code)            // want "logging a field named for a secret"
	slog.Info("loaded", "value", cfg.signingKeyPEM) // want "logging a field named for a secret"
}

func badHeaders(r *http.Request) {
	slog.Info("request", "from", r.Header.Get("Authorization")) // want "logging a field named for a secret"

	from := r.Header.Get("x-api-key")
	slog.Info("request", "from", from) // want "logging a field named for a secret"

	slog.Info("request", "from", r.Header["Authorization"][0]) // want "logging a field named for a secret"

	first := r.Header["Authorization"][0]
	slog.Info("request", "from", first) // want "logging a field named for a secret"

	all := r.Header["Cookie"]
	slog.Info("request", "from", all[0]) // want "logging a field named for a secret"
}

func goodHeaders(r *http.Request, names map[string][]string, name string) {
	kind := r.Header["Content-Type"][0]
	slog.Info("request", "type", kind, "from", names["Authorization"][0], "other", r.Header[name][0])
}

// What a variable holds last counts.
func goodRedacted(r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	body = redact(body)
	slog.Info("request", "body", body, "text", string(body))
}

func badReadLater(r *http.Request) {
	body := []byte("none")
	body, _ = io.ReadAll(r.Body)
	slog.Info("request", "body", body) // want "logging the whole body of a request"
}

func redact(body []byte) []byte { return body[:0] }

func badBodies(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	slog.Info("request", "body", body)         // want "logging the whole body of a request"
	slog.Info("request", "body", string(body)) // want "logging the whole body of a request"

	text := string(body)
	slog.Info("request", "body", text) // want "logging the whole body of a request"

	var order map[string]any
	_ = json.Unmarshal(body, &order)
	slog.Info("request", "order", order) // want "logging the whole body of a request"

	var other any
	_ = json.NewDecoder(r.Body).Decode(&other)
	slog.Info("request", "order", other) // want "logging the whole body of a request"

	var third any
	decoder := json.NewDecoder(r.Body)
	_ = decoder.Decode(&third)
	slog.Info("request", "order", third) // want "logging the whole body of a request"
}

func goodSources(r *http.Request, response *http.Response, password string, cfg settings, statusCode string) {
	body, _ := io.ReadAll(r.Body)

	var (
		order map[string]any
		count int
		own   said
	)
	_ = json.Unmarshal(body, &order)
	_ = json.Unmarshal(body, &count)
	_ = json.Unmarshal(body, &own)
	slog.Info("request", "item", order["item"], "bytes", len(body), "count", count, "own", own)

	answer, _ := io.ReadAll(response.Body)
	slog.Info("answer", "body", string(answer), "type", r.Header.Get("Content-Type"))

	hashedPassword2 := redacted(password)
	slog.Info("login", "value", hashedPassword2, "name", cfg.Name, "cert_pem", cfg.certPEM, "status_code", statusCode)

	text := password
	text = "none"
	slog.Info("login", "value", text)
}
