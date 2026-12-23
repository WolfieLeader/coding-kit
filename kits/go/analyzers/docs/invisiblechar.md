# invisiblechar

Refuses characters that you can't see in the source.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

The program reads a byte that the reviewer doesn't see, so two words that look the same aren't. Below, `<U+200B>` stands for the hidden character.

## ❌ Bad

```go
const role = "admin<U+200B>"
```

## ✅ Good

Write the escape when you need the character.

```go
const zeroWidthSpace = "\u200b"
```

## Details

Characters that render as nothing, anywhere in a Go file: zero-width space, soft hyphen, LRM/RLM/ALM marks, Hangul fillers, invisible operators, format characters of music and shorthand, code points that have no character yet, tag characters (U+E0000-E007F) and two or more variation selectors with nothing visible between them. In a string the program sees a byte the reviewer does not (`"admin\u200b"` is not `"admin"`). bidichk holds the bidi controls, asciicheck the identifiers and the Go scanner a misplaced BOM; zero-width joiners and one variation selector (emoji, Persian) are text, and so are the zero-width space between Thai, Lao, Khmer or Burmese letters and the flags of England, Scotland and Wales. A joiner between two English letters, or four in a row, joins nothing and is reported. Fix: delete it, or write it as an escape.
