# validate

`Decode[T]` reads a JSON request body into a typed value and checks it, on top of `encoding/json/v2` and your own [go-playground/validator](https://github.com/go-playground/validator) instance. It does not replace either: you keep your `*validator.Validate`, its custom rules and your version of it (Go's minimal version selection picks the newer of yours and this module's).

```sh
go get github.com/WolfieLeader/coding-kit/go/validate@v0.1.0
```

```go
var v = validator.New(validator.WithRequiredStructEnabled())

func createUser(w http.ResponseWriter, r *http.Request) {
	in, err := validate.Decode[CreateUser](v, w, r)
	if err != nil {
		validate.WriteError(w, err) // 400, 413 or 415 as RFC 9457 problem details
		return
	}
	// in passed every check.
}
```

[`example_test.go`](example_test.go) runs this handler and shows each answer.

## What it adds

| Rule | Why |
| --- | --- |
| **Every field is required** unless it is a pointer or an interface, or tagged `omitzero` or `omitempty`. Only pointers and interfaces accept `null`. | Go cannot tell a missing key from a zero value: a missing `"admin"` decodes as `false`, a missing `"quantity"` as `0`, and no `validate` tag sees it. |
| **One JSON value** other than `null`, sent as `application/json`, at most `MaxBody` (1 MiB), with no unknown or repeated keys. | A body over the limit answers 413 before it fills memory; an unknown key is a typo or a field the client should not set. |
| **Each problem is a JSON Pointer and a code**, such as `{"path":"/name","code":"min","param":"1"}`, and an `Error` holds at most `MaxIssues` (100). | The value sent is never echoed, and a path stops before a map key or an unknown member, which the client chose: an `Error` is safe to log and to send. The cap keeps a 1 MiB body of bad items under 100 ms. |
| **The zero `T` comes back with any error.** | A handler never holds a value that failed a check. |

`T` is usually a struct; a slice, array or map of structs works too, and each element's tags run. `Parse[T](v, data)` runs the same checks on JSON that is not a request body, such as a queue message.

The field rules follow `encoding/json/v2`: a `case:ignore` field is found in any case, an `embed` struct's fields sit in the parent object, a field that shares its name with a shallower or tagged one is not required (v2 never fills it, and drops both of a tie), a `case:ignore` field does not take a key another field names exactly, a field behind a pointer to an unexported embedded struct may be missing (v2 cannot allocate it, and fails a body that sets it), an unexported embedded struct with a JSON name is a member, and an `embed` map or `jsontext.Value` stays empty, because unknown keys are refused. Give free-form data a named field, such as `Meta jsontext.Value` with the tag `json:"meta"`.

## Codes

| Code | Status | Meaning |
| --- | --- | --- |
| `required`, `null` | 400 | A field is missing, or `null` where it cannot be. |
| `unknown_key`, `duplicate_key`, `invalid_type`, `malformed` | 400 | The JSON does not fit `T`. |
| any `validate` tag, such as `email` or `min` | 400 | The tag failed; `param` holds its parameter. |
| `unreadable` | 400 | The body could not be read. |
| `too_large` | 413 | The body is over `MaxBody`. |
| `unsupported_media_type` | 415 | The `Content-Type` is not `application/json`. |

The Go analyzers' [`validatetag`](../vet/README.md) checks the tags `Decode` runs: typo'd rules, rules that panic on the field's kind, cross-field rules naming a missing field, and `required` after `omitempty`. Its [`boundedio`](../vet/README.md) flags a body read without `http.MaxBytesReader`; `Decode` is the paved path that passes it.
