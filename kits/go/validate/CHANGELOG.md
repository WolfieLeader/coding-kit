# Changelog

All notable changes to the `validate` Go module (`github.com/WolfieLeader/coding-kit/kits/go/validate`) are documented in this file. A tag `kits/go/validate/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

### Security
- **TOON pre-check limits:** `toon.Parse` now pre-scans input before calling `toon-go`, rejecting indentation or header brace nesting past 64 levels and tabular/keyed headers whose row expansion exceeds the map or output budget as `malformed`. It tells a list item from a key that starts with `- `, so a header after an empty table isn't taken for one of its rows.
- **Bounded chunk failure checks:** `tooMany` now has `validator` check a large document piece by piece, each in a copy of the root. That closes OOM bypasses from panicking or comma-ok `sl.Top()`/`fl.Top()` rules, `dive,required`, `dive` on scalars, custom `SetTagName` tags, `RegisterStructValidationMapRules`, nested unexported embedded structs, and many failing fields that hold a value. A rule that a piece fails (`min`, `len` or `eq`, also in an alias or an OR, or a custom one, on a list, a list above it or a struct above it) hides no items: they count unless the whole list fails that rule too, and it is a length rule or `unique` in the tag. A tag that `validator` never reads, because map rules replace it or it is for another validator, ends no count. Valid large lists stay accepted, also under those rules, a rule that reads a sibling field, or one that indexes a whole list. The README lists the rules that can still put the count off.
- **YAML alias keys, `!!merge` duplicates and anchor preservation:** `yaml.Parse` now clones scalar and alias mapping keys as `!!str` without mutating anchored nodes in place, rejects non-scalar keys, and normalizes all `!!merge` keys in duplicate-key detection.
- **`Issue.Param` and OR-tag `Issue.Code` sanitization:** `Issue.Param` is now restricted to numeric/length bounds (`min`, `max`, `len`, `gt`, `gte`, `lt`, `lte`) and JSON-mapped cross-field targets, omitting server literals (`eq`, `ne`, `oneof`, etc.) and hidden Go field names. OR-tag `Issue.Code` strips `=...` suffixes so tag literals and Go field names are not leaked, also when a literal has a `|` of its own (`0x7C`). Where no struct tag shows the rule, as with `RegisterStructValidationMapRules`, the code ends at the first rule that has a parameter.

### Fixed
- **`Decode` nil body:** `Decode` now returns 400 `(body) malformed` instead of panicking when `r.Body == nil`.
- **Anonymous struct paths and dotted map keys:** `Parse` now preserves field paths on anonymous top-level structs and parses bracketed map keys containing `.` or `]` accurately so `covered()` deduplicates presence and rule errors cleanly.
- **XML whitespace string lists and `json:",string"`:** `ParseXML` now preserves a lone whitespace-only element as a string item for string slices (while still treating pretty-printed whitespace-only elements as empty for non-string lists), and honors the `json:",string"` tag option.

## 0.5.0

**No change to the code.** This is 0.4.1 under the version that all of `coding-kit` now has, so there is no need to hurry.

## 0.4.1

**Upgrade if you parse into a list of lists, or a map of lists.** The rules of the structs inside never ran, so a bad body passed.

### Fixed
- **`validate.Parse[[][]Line]` checked no `Line`.** `validator` goes down one level, so it read only the outer list. With `validate:"gte=1"` on `qty`, `[[{"sku":"A","qty":0}]]` passed, and now fails at `/0/0/qty`. The same holds for `[]map[string]Line`, `map[string][]Line`, `map[string]map[string]Line`, `[][2]Line`, `[]*[]Line`, three levels, and a named type such as `type Grid [][]Line`. A body that passed 0.4.0 can fail now.

The memory limits hold for these types too. A list with no struct at the end, such as `[][]int`, `[][]byte` or `[][]any`, passes as before.

## 0.4.0

**Upgrade from 0.1.0**, which every project with this module has: a small body can fill its memory. There is no 0.2 or 0.3. From here on, the version is the one of the rest of `coding-kit`.

### Security
- **A small body could fill a server's memory.** Documents under 1 MiB took gigabytes, in every parser of this module. Every version before this one is affected.
  - **Many bad values under one long map key:** `validator` writes the key into every failure, so 502 KB of JSON took 7.3 GB. It needs a `T` with a map of values that have rules.
  - **Deep nesting:** each level kept its whole path. 878 KB of XML took 2 GB for any `T`, and 287 KB of JSON took 1.8 GB for a `T` that holds itself.
  - **Many empty objects:** 996 KB of `{}` took 1 GB for a `T` whose items have ten required pointers, and 351 KB took 1.9 GB when each item holds an array of six such objects. With conditional rules (`required_if`, `required_with`, `eqfield`), 976 KB took 489 MB.
  - **A long map key above missing members:** 977 KB of JSON took 864 MB for a `T` with a map of lists.
  - **YAML aliases and TOON rows:** 494 KB with 2,000 aliases of one string took 5.8 GB, and 199 KB with 1,000 rows under one long key took 1.6 GB.

  The empty objects now take up to about 215 MB, most of it the decoded objects themselves, and each of the others under 60 MB. A document is `malformed` when what `validator` could write about its failures passes 32 MiB and 8 times its size, or when its YAML aliases or TOON rows write out to more than 1 MiB and 10 times its size. A field that is left out counts only when your rules refuse it empty, so 60,000 rows with most fields left out still pass. A rule in a row that reads the whole document (`ltecsfield`, `sl.Top()`) sees only its row there, and can refuse such a list. If it panics on that row, each empty field counts when its own `validate` tag refuses it. A list of up to 1 MiB of bad items still costs about 100 times its size: give a list a `max` rule.
- **A small body could hold a processor for seconds.** The YAML and TOML libraries compared each key with every other key. 680 KB of YAML with 100,000 keys took 27 seconds and now takes less than one. 848 KB of TOML with 80,000 keys took 6 seconds, and TOML with more than about 60,000 keys, or 13,000 tables of three keys, is now `malformed`. The tables of one `[[item]]` list don't add up.

### Fixed
- **YAML took a key twice when one of the two was an alias:** `&a role: user` and `*a : admin` gave `admin`. It is `malformed` now.
- **A long list of plain values was refused.** 500,000 numbers in a field with a long name were `malformed`, though no rule read them. Items now count towards the memory limit only when their field's tag has `dive`, or when the document's own keys make their paths long.

## 0.1.0

### Added
- **`Decode[T]` and `Parse[T]`:** decode one JSON value into `T` with `encoding/json/v2` (no unknown or repeated keys, at most `MaxBody`, `application/json` only), require every field that is not a pointer, an interface, `omitzero` or `omitempty` (only the fields `encoding/json/v2` fills: of two that share a JSON name, the shallower, then the tagged one, and neither when they tie; a `case:ignore` field is not found under another field's exact name; a field behind a nil pointer to an unexported embedded struct, which v2 cannot set, may be missing; an unexported embedded struct with a JSON name is a member), then run the application's own `*validator.Validate`. Each problem is a JSON Pointer and a code, never the value sent.
- **`MaxIssues`:** an `Error` holds at most 100 issues, which keeps the work linear: a 1 MiB body of bad list items answers in under 100 ms. One input always gets the same issues in the same order: validator walks a map in random order, so a map's issues are sorted by path.
- **Lists and maps:** a slice, array or map `T` runs each struct element's tags.
- **Go 1.27.0:** the module asks for `go 1.27.0`, the first release with `encoding/json/v2` on by default, so adding it leaves a consumer's `go` line alone.
- **XML, YAML, TOML and TOON:** `ParseXML[T]` (standard library) and the `yaml`, `toml` and `toon` sub-packages turn a document into the JSON it means and run every check on it, with the same `json` tags, paths and codes. YAML is read as 1.2 (`no` is a string), and its dates, like TOML's local ones, stay the text written. A repeated key, a second YAML document, an alias bomb, a TOON row count that does not match, and an XML DOCTYPE are `malformed`. In XML a list member is its element repeated, and a lone empty element is the empty list.
- **`ParseValue[T]`:** runs the checks on any decoder's output. A `float64` or `float32` fills only a float field, so `8080.0` is `invalid_type` for an `int`. TOON has one number type, so its whole numbers up to 2^53 - 1 fill integer fields, and one past it, which may have been rounded, fills only a float.
- **`WriteError`:** answers an `*Error` as RFC 9457 problem details (`application/problem+json`) with its status, and any other error with a bare 500.
