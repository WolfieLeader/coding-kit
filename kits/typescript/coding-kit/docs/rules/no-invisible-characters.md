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

## ✅ Good

Write the escape when you need the character.

```ts
const zeroWidthSpace = "\u200B";
```

```ts
const flag = "☀️";
```

## Details

Refuse Trojan Source BiDi controls, zero-width chars, Unicode Tag characters, and the rest of what Unicode says a program should show as nothing (`Default_Ignorable_Code_Point`), apart from the variation selectors of Mongolian. A pair of direction isolates may stay in right-to-left text, and so may the zero-width space between Thai, Lao, Khmer or Burmese letters and the flags of England, Scotland and Wales. A zero-width joiner may stay where a script or an emoji needs one: not between two English letters or two variation selectors, nor four in a row, where it only hides data.
