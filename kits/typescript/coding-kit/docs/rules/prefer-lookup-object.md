# prefer-lookup-object

Use a table for a long `switch` that only turns one value into another.

**Severity:** ⚪ Low · **Stack:** Core TypeScript · **Runs:** Opt-in (Style)

## Why

A table shows all the pairs at a glance, and TypeScript can check that none is missing.

## ❌ Bad

```ts
function label(status: Status) {
  switch (status) {
    case "new": return "New";
    case "paid": return "Paid";
    case "sent": return "On its way";
    case "done": return "Delivered";
    case "back": return "Returned";
    case "lost": return "Lost";
    default: return "Unknown";
  }
}
```

## ✅ Good

```ts
const LABELS: Record<Status, string> = {
  new: "New",
  paid: "Paid",
  sent: "On its way",
  done: "Delivered",
  back: "Returned",
  lost: "Lost",
};
```

## Details

Suggest replacing long repetitive literal-mapping `if`/`switch` chains with a `const` lookup table.
