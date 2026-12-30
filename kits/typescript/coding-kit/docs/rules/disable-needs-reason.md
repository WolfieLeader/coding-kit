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

Require a reason on every lint disable comment, after ` -- ` or in a comment on the line above, in any language, and refuse self-suppression. A reason has at least 6 letters or digits, and not digits alone; a Chinese, Japanese or Korean character counts as three. A disable comment for more than a line needs its `oxlint-enable` further down.

A disable that names no rule, such as `/* oxlint-disable */` or `// oxlint-disable-line`, turns every rule off, this one too. So its report stands on the comment's own text, which that comment doesn't cover. Two of them on one line can hide each other's report, and then the rule stops the run with an error that no comment turns off. List generated files in `ignorePatterns`.

A rule counts under its plugin's long name too: `eslint-plugin-coding-kit/no-shell-exec` is `coding-kit/no-shell-exec`.

`lockedRules: ["no-debugger"]` replaces the list of rules that no comment may turn off. `checkEffectiveConfig()` refuses a list that leaves out a built-in one, so start from the exported `LOCKED_KIT_RULES`: `lockedRules: [...LOCKED_KIT_RULES, "no-debugger"]`.
