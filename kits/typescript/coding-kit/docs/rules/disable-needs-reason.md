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

This one was for a while, and its while is over.

```ts
// oxlint-disable-next-line no-console -- expires: 2026-12-01 (#42) remove once the CLI has its own logger
console.log(banner);
```

## ✅ Good

```ts
// oxlint-disable-next-line no-console -- the CLI prints its banner to stdout
console.log(banner);
```

## Details

Require a reason on every lint disable comment, after ` -- ` or in a comment on the line above, in any language, and refuse self-suppression. A reason has at least 6 letters or digits, and not digits alone; a Chinese, Japanese or Korean character counts as three. A disable comment for more than a line needs its `oxlint-enable` further down.

A disable that names no rule, such as `/* oxlint-disable */` or `// oxlint-disable-line`, turns every rule off, this one too. So its report stands on the comment's own text, which that comment doesn't cover. Two of them on one line can hide each other's report, and then the rule stops the run with an error that no comment turns off. List generated files in `ignorePatterns`.

A rule counts under its plugin's long name too: `eslint-plugin-coding-kit/no-shell-exec` is `coding-kit/no-shell-exec`.

### An exception that ends

Without `expires:` an exception is permanent. With it, the rule reports the comment from the day after the date, in UTC:

```text
-- expires: YYYY-MM-DD (#N) <deletion trigger>
-- temporary shim; expires: 2027-01-20 (#42) delete when the legacy API is gone
```

- **The date** is a real day, at most 30 days ahead. `maxExpiryDays: 14` makes that shorter, and `checkEffectiveConfig()` refuses more than 30.
- **The issue** is `#N`, `owner/repo#N` or an `https://` link with a number in its path.
- **The deletion trigger** says what has to happen first, in at least 10 characters and 2 words. It stands behind the date.

The date counts in the reason itself. When the comment above is the reason, it counts there, on any line of it. A comment behind code is about that code, so a date in it doesn't count.

A reason may also say that a cookie or a token expires, so the place of the word decides:

| Where | What counts as an end date |
| --- | --- |
| First in the reason, or after `;`, `(` or a full stop | `expires:` with anything behind it, so `expires: soon` is reported. An amount such as `expires: 0` or `expires: 30d` counts only with a `#` further on |
| Anywhere else | `expires:` with a year behind it. `{ path: "/", expires: 0 }` and `prints expires: Thu, 01 Jan 1970` are no dates |
| In quotes, first in `{ }`, or in a name such as `cookie.expires` | Nothing |

`expires = 2027-01-20`, `expires : 2027-01-20`, `expires 2027-01-20` and `expiry: 2027-01-20` count too: first in the reason or after `;`, `(` or a full stop, and elsewhere with the issue right behind the date.

`today: "2027-01-02"` stops the clock for a test of your setup. `checkEffectiveConfig()` refuses it in a config.

### Locked rules

`lockedRules: ["no-debugger"]` replaces the list of rules that no comment may turn off. `checkEffectiveConfig()` refuses a list that leaves out a built-in one, so start from the exported `LOCKED_KIT_RULES`: `lockedRules: [...LOCKED_KIT_RULES, "no-debugger"]`.
