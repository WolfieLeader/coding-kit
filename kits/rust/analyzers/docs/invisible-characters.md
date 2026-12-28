# invisible-characters

Refuses characters that you can't see in the source.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

The program reads a character that the reviewer doesn't see, so two words that look the same aren't. Below, `<U+200B>` stands for the hidden character.

## ❌ Bad

```rust
const ROLE: &str = "admin<U+200B>";
```

```rust
// run<U+E0069><U+E0074> this
```

## ✅ Good

Write the escape when you need the character.

```rust
const ZERO_WIDTH_SPACE: &str = "\u{200b}";
```

```rust
const FAMILY: &str = "👩<U+200D>💻";
```

## Details

Reports what Unicode says a program should show as nothing (`Default_Ignorable_Code_Point`), in strings and in comments: the zero-width space, the soft hyphen, direction marks, Hangul fillers, invisible operators, a byte order mark after the start, tag characters, and two or more variation selectors with nothing visible between them. A row of them is one finding.

Text that needs one passes: a joiner in an emoji or in Persian, one variation selector, the zero-width space between two Thai, Lao, Khmer or Burmese letters, and the flags of England, Scotland and Wales. A joiner between two English letters, or four in a row, joins nothing and is reported.

`rustc` refuses direction overrides such as U+202E itself (`text_direction_codepoint_in_literal`). One mistake gets one report, so this rule leaves them out. Clippy's `invisible_characters` knows three characters, and only in strings.
