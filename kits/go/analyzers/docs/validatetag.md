# validatetag

Catches `validate` tags that panic or check nothing.

**Severity:** 🟡 Medium · **Stack:** Validation (go-playground) · **Runs:** Always

## Why

validator reads its tags when the program runs, so a misspelled one, such as `uuidv4` for `uuid4`, panics on the first request. Some mistakes never fail at all.

## ❌ Bad

```go
type SignUp struct {
	Invite string `validate:"uuidv4"`
}
```

After `omitempty` an empty value is never looked at, so `required` can't fail.

```go
type SignUp struct {
	Email string `validate:"omitempty,required"`
}
```

## ✅ Good

```go
type SignUp struct {
	Invite string `validate:"uuid4"`
	Email  string `validate:"required,email"`
	Age    int    `validate:"omitempty,min=18"`
}
```

## Details

go-playground/validator `validate` tags that panic the first time the type is checked, or never check what they say: a rule one edit from a built-in (`Required` for `required`), an empty rule or a space around one (`required, email`), `keys` or `endkeys` out of place, `dive` on a non-list, a rule on a kind it panics on (`min` on a bool, `datetime` on a `time.Time`), a number it cannot read (`max=1.5` on an int), `unique` on elements validator cannot hash (`[][]string`) or naming a missing field, `spicedb` with a parameter it does not know, a `oneof` value an int never equals, a cross-field rule naming a missing field (often the JSON name), `required` after `omitempty`, and a tag key one or two edits from `validate`. Unexported fields are skipped, as validator skips them. Rules follow validator v10.30.6; a test reads its source to keep them complete.
