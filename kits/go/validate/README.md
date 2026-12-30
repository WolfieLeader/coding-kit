# validate

`Decode[T]` reads a JSON request body into a typed value and checks it, on top of `encoding/json/v2` and your own [go-playground/validator](https://github.com/go-playground/validator) instance. It does not replace either: you keep your `*validator.Validate`, its custom rules and your version of it (Go's minimal version selection picks the newer of yours and this module's).

```sh
go get github.com/WolfieLeader/coding-kit/kits/go/validate@v0.5.0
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

## Formats

One set of `json` tags serves five formats. Each document is turned into the JSON it means, and `Parse` runs every check below on it, with the same paths and codes.

```go
cfg, err := yaml.Parse[Config](v, data) // github.com/WolfieLeader/coding-kit/kits/go/validate/yaml
```

| Format | Call | Read by | What to know |
| --- | --- | --- | --- |
| JSON | `validate.Decode[T](v, w, r)`, `validate.Parse[T](v, data)` | `encoding/json/v2` | The reference the other rows follow. |
| XML | `validate.ParseXML[T](v, data)` | `encoding/xml` | The root element is the `T`, and attributes and child elements are its members. A list member is its element repeated: `<tags>a</tags><tags>b</tags>`, and a lone `<tags/>` is the empty list. Text fills a number or a bool field when it spells one. A DOCTYPE is `malformed`. |
| YAML | `yaml.Parse[T](v, data)` | `go.yaml.in/yaml/v4`, YAML 1.2 | `no` is a string, not `false`. A date or a `!!binary` value stays the text written: a string field keeps `2026-12-21`, not a midnight time. One document only; an alias bomb is `malformed`. |
| TOML | `toml.Parse[T](v, data)` | `github.com/pelletier/go-toml/v2` | A local date or time stays the text written; an offset date-time becomes RFC 3339 text. More than about 60,000 keys is `malformed`: the library compares each key with those before it. The tables of one `[[item]]` list don't add up. |
| TOON | `toon.Parse[T](v, data)` | `github.com/toon-format/toon-go`, strict mode | A row count that does not match its rows, nesting past 64 levels, or tabular rows whose expansion exceeds the pre-check budget is `malformed`. A whole number past 2^53 may have been rounded, so it fills only a float field. |
| Any other | `validate.ParseValue[T](v, doc)` | your decoder, into an `any` | Hand integers over as `int64`: a `float64` or `float32` fills only a float field. |

- **A float never fills an integer field** in XML, YAML or TOML: `8080.0` is `invalid_type` for an `int`, as it is in JSON. TOON is the exception, since it has one number type, as JavaScript does.
- **Cap the input** before `ParseXML` or a format's `Parse`, as `Decode` does with `MaxBody`: they read all they are given.
- **A repeated key** is `malformed` in YAML, TOML and TOON, which forbid it, and `duplicate_key` with its path in JSON and XML.
- **Only the standard library's formats are in `validate`.** YAML, TOML and TOON are sub-packages, so a service that reads only JSON or XML builds none of their decoders.

## What it adds

| Rule | Why |
| --- | --- |
| **Every field is required** unless it is a pointer or an interface, or tagged `omitzero` or `omitempty`. Only pointers and interfaces accept `null`. | Go cannot tell a missing key from a zero value: a missing `"admin"` decodes as `false`, a missing `"quantity"` as `0`, and no `validate` tag sees it. |
| **One JSON value** other than `null`, sent as `application/json`, at most `MaxBody` (1 MiB), with no unknown or repeated keys. | A body over the limit answers 413 before it fills memory; an unknown key is a typo or a field the client should not set. |
| **Each problem is a JSON Pointer and a code**, such as `{"path":"/name","code":"min","param":"1"}`, and an `Error` holds at most `MaxIssues` (100). | The value sent is never echoed, and a path stops before a map key or an unknown member, which the client chose: an `Error` is safe to log and to send. The cap keeps a 1 MiB body of bad items under 100 ms. |
| **The zero `T` comes back with any error.** | A handler never holds a value that failed a check. |

`T` is usually a struct; a slice, array or map of structs works too, and each element's tags run. `Parse[T](v, data)` runs the same checks on JSON that is not a request body, such as a queue message.

**A large document that could produce many failures is looked at twice**, first in pieces, and is `malformed` when that look counts more than 32 MiB of failures (or 8 times the document's size). Each piece sits in a copy of the document, so your tags, aliases, `SetTagName`, `RegisterStructValidationMapRules`, `sl.Top()` and `fl.Top()` work there too.

The count is an estimate, and three kinds of rules can put it off:

- **A rule in a row that reads a whole list** can answer differently, because a list can be shorter than in the document, with its indexes starting at 0. With `len(top.Rows) > 50000` in each row's rule, the first look finds no failure, and the second one writes them all. Check such a rule once, on `T`, and not in each row.
- **A rule that no piece satisfies**, because it panics on one, adds up all items, or wants a length such as `len=520000`: the items are then checked outside of the document, where `Top` and `Parent` are the same struct. A rule that reads `Top` can be counted wrong, and so can a field whose tag isn't the one in use, because map rules replace it or another tag comes first.
- **A rule that only the whole list fails**, such as `max=3` or a custom one, keeps `validator` from the items, but the first look can still count them. So a large body can be `malformed` where a smaller one names the rule.

The field rules follow `encoding/json/v2`: a `case:ignore` field is found in any case, an `embed` struct's fields sit in the parent object, a field that shares its name with a shallower or tagged one is not required (v2 never fills it, and drops both of a tie), a `case:ignore` field does not take a key another field names exactly, a field behind a pointer to an unexported embedded struct may be missing (v2 cannot allocate it, and fails a body that sets it), an unexported embedded struct with a JSON name is a member, and an `embed` map or `jsontext.Value` stays empty, because unknown keys are refused. Give free-form data a named field, such as `Meta jsontext.Value` with the tag `json:"meta"`.

## Durations

A `time.Duration` field answers `invalid_type` for every value, `"5s"` and `5000000000` alike: `encoding/json/v2` has no default form for it, and Go 1.27 refuses a `format` option in its tag. Give the field a named type that reads text:

```go
// Duration is a time.Duration that a document writes as text, such as "1m30s".
type Duration time.Duration

func (d *Duration) UnmarshalText(text []byte) error {
	parsed, err := time.ParseDuration(string(text))
	*d = Duration(parsed)

	return err
}

type Job struct {
	Timeout Duration `json:"timeout" validate:"min=1000000000"` // one second, in nanoseconds
}
```

`"1m30s"` fills it, and a number or other text is `invalid_type`. `ExampleParse_duration` in [`example_test.go`](example_test.go) runs this type.

## Codes

| Code | Status | Meaning |
| --- | --- | --- |
| `required`, `null` | 400 | A field is missing, or `null` where it cannot be. |
| `unknown_key`, `duplicate_key`, `invalid_type`, `malformed` | 400 | The document does not fit `T`, or is not valid in its format. |
| any `validate` tag, such as `email` or `min` | 400 | The tag failed; `param` holds the bound for `min`/`max`/`len`/`gt`/`gte`/`lt`/`lte` or the target JSON member for cross-field rules, omitting server literals such as `eq` and `oneof`. |
| `unreadable` | 400 | The body could not be read. |
| `too_large` | 413 | The body is over `MaxBody`. |
| `unsupported_media_type` | 415 | The `Content-Type` is not `application/json`. |

The Go analyzers' [`validatetag`](../analyzers/README.md) checks the tags `Decode` runs: typo'd rules, rules that panic on the field's kind, cross-field rules naming a missing field, and `required` after `omitempty`. Its [`boundedio`](../analyzers/README.md) flags a body read without `http.MaxBytesReader`; `Decode` is the paved path that passes it.
