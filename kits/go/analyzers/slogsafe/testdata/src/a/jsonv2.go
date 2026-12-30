package a

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"io"
	"log/slog"
	"net/http"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

func badDecodedV2(r *http.Request) {
	var read map[string]any
	_ = json.UnmarshalRead(r.Body, &read, json.RejectUnknownMembers(true))
	slog.Info("request", "body", read) // want "logging the whole body of a request"

	body, _ := io.ReadAll(r.Body)

	var parsed any
	_ = json.Unmarshal(body, &parsed)
	slog.Info("request", "body", parsed) // want "logging the whole body of a request"

	dec := jsontext.NewDecoder(r.Body)

	var item map[string]any
	_ = json.UnmarshalDecode(dec, &item)
	slog.Info("request", "body", item) // want "logging the whole body of a request"

	value, _ := dec.ReadValue()
	slog.Info("request", "body", value) // want "logging the whole body of a request"

	var again any
	_ = json.UnmarshalDecode(jsontext.NewDecoder(r.Body), &again)
	slog.Info("request", "body", again) // want "logging the whole body of a request"
}

func badValidated(v *validate.Validate, w http.ResponseWriter, r *http.Request) {
	in, _ := validate.Decode[map[string]any](v, w, r)
	slog.Info("request", "body", in) // want "logging the whole body of a request"

	body, _ := io.ReadAll(r.Body)
	parsed, _ := validate.Parse[any](v, body)
	slog.Info("request", "body", parsed) // want "logging the whole body of a request"

	doc, _ := validate.ParseXML[any](v, body)
	slog.Info("request", "body", doc) // want "logging the whole body of a request"
}

// A response, a file and a queue's message are no request.
func goodDecodedV2(v *validate.Validate, res *http.Response, message []byte) {
	var read map[string]any
	_ = json.UnmarshalRead(res.Body, &read)
	slog.Info("answer", "body", read)

	var item any
	_ = json.UnmarshalDecode(jsontext.NewDecoder(res.Body), &item)
	slog.Info("answer", "body", item)

	parsed, _ := validate.Parse[any](v, message)
	slog.Info("message", "body", parsed)
}
