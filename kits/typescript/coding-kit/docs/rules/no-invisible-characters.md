# no-invisible-characters

Refuses characters that you can't see in the source.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

A hidden character makes code read differently from what runs, which is how a Trojan Source attack gets past review. Below, `<U+202E>` stands for the hidden character.

## ❌ Bad

```ts
const role = "user<U+202E>admin";
```

```ts
const name = "a<U+200B>b";
```

A joiner at the end makes two texts that look the same and aren't.

```ts
const role = "admin<U+200D>";
```

## ✅ Good

Write the escape when you need the character.

```ts
const zeroWidthSpace = "\u200B";
```

```ts
const flag = "☀️";
```

## Details

Refuse Trojan Source BiDi controls, zero-width chars, Unicode Tag characters, and the rest of what Unicode says a program should show as nothing (`Default_Ignorable_Code_Point`). U+2028 and U+2029 count as hidden: JavaScript ends a line there, and most editors don't show it, so code after one can look like a comment. A pair of direction isolates may stay in right-to-left text, and so may the zero-width space between Thai, Lao, Khmer or Burmese letters and the flags of England, Scotland and Wales. A zero-width joiner may stay after an emoji or a letter of a script such as Persian or Hindi: not after an English letter, a quote or a space, nor four in a row, where it only hides data. Before a letter of such a script it may also follow an English word, a number, and what a bracket or a closing quote ends, as in `${count}` with a Persian ending. A variation selector of Mongolian may stay after a Mongolian letter, one at a time.
