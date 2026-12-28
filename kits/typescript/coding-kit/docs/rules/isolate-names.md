# isolate-names

Isolate a name that someone typed inside Hebrew or Arabic text.

**Severity:** ⚪ Low · **Stack:** React, Design system · **Runs:** Opt-in (prod)

## Why

In right-to-left text, the digits and punctuation of a name take the direction of what stands around them. A shop called "24/7 Books" reads as "Books 24/7", and only for the names that nobody tried.

## ❌ Bad

```ts
const title = `שלום ${customerName}`;
```

```tsx
const Title = ({ customer }: TitleProps) => <p>مرحبا {customer.customerName}</p>;
```

## ✅ Good

```ts
const title = `שלום ${isolated(customerName)}`;
```

```ts
const title = `שלום \u2068${customerName}\u2069`;
```

```tsx
const Title = ({ customer }: TitleProps) => (
  <p>
    مرحبا <bdi>{customer.customerName}</bdi>
  </p>
);
```

## Options

The examples use:

```json
{
  "names": ["customerName"],
  "isolators": ["isolated"]
}
```

## Details

`names` lists the variables, fields and functions that hold a text someone typed. The rule says nothing without it. `isolators` lists your own functions that put a text between `\u2068` and `\u2069`. They count by their name, wherever they come from. `importFrom: ["core/bidi"]` asks more: only a function imported from that module counts, `../core/bidi.ts` or `~/core/bidi`, and one that this file writes itself does not.

A name counts in a template with Hebrew or Arabic letters, and as a JSX child beside such text. It is followed into `user.customerName.trim()`, `customerName || "Guest"`, both sides of a `? :`, and `String(customerName)`. A template with a tag is left to that tag, and so is an attribute such as `title={customerName}`. A text of a table at the top of the file, `LABELS.open.name`, passes: nobody typed it.
