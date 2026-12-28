# Source holds no character that a reviewer can't see

A zero-width space makes `"admin"` a different string, a direction override shows code in another order than it runs, and tag characters hide whole sentences from people but not from programs. Write a needed one as an escape.

In the cases, `<U+200B>` stands for the character itself.

Checked by `no-invisible-characters` (TypeScript), `invisiblechar` (Go), `invisible-characters` or `PLE2502` (Python) and `invisible-characters` or `text_direction_codepoint_in_literal` (Rust). The second name of Python and Rust is the rule of Ruff and of `rustc` for direction overrides, which the kit's own rule leaves to them.

> **No Blood case:** neither the compiler nor the kit reads for them. `check-unicode.ts` of the repo kit does, in every file.

## Bad: a zero-width space in a string

```ts
export const role = "admin<U+200B>"; // bad
```

```go
package role

const role = "admin<U+200B>" // bad
```

```py
ROLE = "admin<U+200B>"  # bad
```

```rs
pub const ROLE: &str = "admin<U+200B>"; // bad
```

## Bad: hidden text in a comment

```ts
/* run<U+E0069><U+E0067><U+E006E><U+E006F><U+E0072><U+E0065> it */ export const role = "admin"; // bad
```

```go
package role

/* run<U+E0069><U+E0067><U+E006E><U+E006F><U+E0072><U+E0065> it */ const role = "admin" // bad
```

```py
ROLE = "admin"  # run<U+E0069><U+E0067><U+E006E><U+E006F><U+E0072><U+E0065> it # bad
```

```rs
/* run<U+E0069><U+E0067><U+E006E><U+E006F><U+E0072><U+E0065> it */ pub const ROLE: &str = "admin"; // bad
```

## Bad: a filler that looks like a space

```ts
export const name = "a<U+3164>b"; // bad
```

```go
package role

const name = "a<U+3164>b" // bad
```

```py
NAME = "a<U+3164>b"  # bad
```

```rs
pub const NAME: &str = "a<U+3164>b"; // bad
```

## Bad: a mark that only a music program reads

```ts
export const role = "admin<U+1D173>"; // bad
```

```go
package role

const role = "admin<U+1D173>" // bad
```

```py
ROLE = "admin<U+1D173>"  # bad
```

```rs
pub const ROLE: &str = "admin<U+1D173>"; // bad
```

## Bad: a format character that Unicode gave up

```ts
export const role = "admin<U+206A>"; // bad
```

```go
package role

const role = "admin<U+206A>" // bad
```

```py
ROLE = "admin<U+206A>"  # bad
```

```rs
pub const ROLE: &str = "admin<U+206A>"; // bad
```

## Bad: a break between two letters that never need one

```ts
export const role = "管理<U+200B>员"; // bad
```

```go
package role

const role = "管理<U+200B>员" // bad
```

```py
ROLE = "管理<U+200B>员"  # bad
```

```rs
pub const ROLE: &str = "管理<U+200B>员"; // bad
```

## Bad: hidden letters behind a flag that no region has

```ts
export const flag = "🏴<U+E0061><U+E0064><U+E006D><U+E0069><U+E006E><U+E007F>"; // bad
```

```go
package role

const flag = "🏴<U+E0061><U+E0064><U+E006D><U+E0069><U+E006E><U+E007F>" // bad
```

```py
FLAG = "🏴<U+E0061><U+E0064><U+E006D><U+E0069><U+E006E><U+E007F>"  # bad
```

```rs
pub const FLAG: &str = "🏴<U+E0061><U+E0064><U+E006D><U+E0069><U+E006E><U+E007F>"; // bad
```

## Bad: joiners in a row, which spell out hidden data

```ts
export const name = "ok<U+200C><U+200D><U+200C><U+200C>"; // bad
```

```go
package role

const name = "ok<U+200C><U+200D><U+200C><U+200C>" // bad
```

```py
NAME = "ok<U+200C><U+200D><U+200C><U+200C>"  # bad
```

```rs
pub const NAME: &str = "ok<U+200C><U+200D><U+200C><U+200C>"; // bad
```

## Bad: a joiner between two English letters

```ts
export const role = "ad<U+200C>min"; // bad
```

```go
package role

const role = "ad<U+200C>min" // bad
```

```py
ROLE = "ad<U+200C>min"  # bad
```

```rs
pub const ROLE: &str = "ad<U+200C>min"; // bad
```

## Bad: variation selectors with joiners between them

```ts
export const name = "ok<U+E0148><U+200D><U+E0165><U+200D><U+E016C>"; // bad
```

```go
package role

const name = "ok<U+E0148><U+200D><U+E0165><U+200D><U+E016C>" // bad
```

```py
NAME = "ok<U+E0148><U+200D><U+E0165><U+200D><U+E016C>"  # bad
```

```rs
pub const NAME: &str = "ok<U+E0148><U+200D><U+E0165><U+200D><U+E016C>"; // bad
```

## Bad: a direction override

```ts
export const role = "user<U+202E> // admin<U+202C>"; // bad
```

```go
package role

const role = "user<U+202E> // admin<U+202C>" // bad
```

```py
ROLE = "user<U+202E> // admin<U+202C>"  # bad
```

```rs
pub const ROLE: &str = "user<U+202E> // admin<U+202C>"; // bad
```

> **Go differs:** `bidichk`, which the Go kit turns on in golangci-lint, already reports these, and one mistake gets one report.

## Good: the character as an escape

```ts
export const separator = "\u200b";
```

```go
package role

const separator = "\u200b"
```

```py
SEPARATOR = "\u200b"
```

```rs
pub const SEPARATOR: &str = "\u{200b}";
```

## Look-alike: an emoji made of several characters

```ts
export const family = "👩<U+200D>💻 ❤<U+FE0F> 👁<U+FE0F><U+200D>🗨<U+FE0F>";
```

```go
package role

const family = "👩<U+200D>💻 ❤<U+FE0F> 👁<U+FE0F><U+200D>🗨<U+FE0F>"
```

```py
FAMILY = "👩<U+200D>💻 ❤<U+FE0F> 👁<U+FE0F><U+200D>🗨<U+FE0F>"
```

```rs
pub const FAMILY: &str = "👩<U+200D>💻 ❤<U+FE0F> 👁<U+FE0F><U+200D>🗨<U+FE0F>";
```

## Look-alike: a joiner that Persian needs

```ts
export const wants = "می<U+200C>خواهم";
```

```go
package role

const wants = "می<U+200C>خواهم"
```

```py
WANTS = "می<U+200C>خواهم"
```

```rs
pub const WANTS: &str = "می<U+200C>خواهم";
```

## Look-alike: a joiner between an English word and its Persian ending

```ts
export const plural = "API<U+200C>ها";
```

```go
package role

const plural = "API<U+200C>ها"
```

```py
PLURAL = "API<U+200C>ها"
```

```rs
pub const PLURAL: &str = "API<U+200C>ها";
```

## Look-alike: the flag of Scotland

```ts
export const flag = "🏴<U+E0067><U+E0062><U+E0073><U+E0063><U+E0074><U+E007F>";
```

```go
package role

const flag = "🏴<U+E0067><U+E0062><U+E0073><U+E0063><U+E0074><U+E007F>"
```

```py
FLAG = "🏴<U+E0067><U+E0062><U+E0073><U+E0063><U+E0074><U+E007F>"
```

```rs
pub const FLAG: &str = "🏴<U+E0067><U+E0062><U+E0073><U+E0063><U+E0074><U+E007F>";
```

## Look-alike: where a line may break, in a script without spaces

```ts
export const settings = "ການ<U+200B>ຕັ້ງ<U+200B>ຄ່າ";
```

```go
package role

const settings = "ການ<U+200B>ຕັ້ງ<U+200B>ຄ່າ"
```

```py
SETTINGS = "ການ<U+200B>ຕັ້ງ<U+200B>ຄ່າ"
```

```rs
pub const SETTINGS: &str = "ການ<U+200B>ຕັ້ງ<U+200B>ຄ່າ";
```
