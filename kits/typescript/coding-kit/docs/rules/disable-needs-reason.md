# disable-needs-reason

Say why when you turn a rule off.

**Severity:** ⚪ Low · **Stack:** Core TypeScript · **Runs:** Always

## Why

Without a reason nobody knows whether the exception is still right, and the comment gets copied. The reason goes after ` -- `, or in a comment on the line above. The security rules can't be turned off in a comment at all.

## ❌ Bad

```ts
// oxlint-disable-next-line no-console
console.log(banner);
```

This also turns the rule off for code that nobody has written yet.

```ts
/* oxlint-disable no-console -- this file prints */
console.log(banner);
```

## ✅ Good

```ts
// oxlint-disable-next-line no-console -- the CLI prints its banner to stdout
console.log(banner);
```

## Details

Require a reason on every lint disable comment, after ` -- ` or in a comment on the line above, and refuse self-suppression. A disable comment for more than a line needs its `oxlint-enable` further down.

`lockedRules: ["no-debugger"]` replaces the list of rules that no comment may turn off.
