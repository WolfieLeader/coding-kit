# structured-logs

Log a fixed message and put the values in fields.

**Severity:** ⚪ Low · **Stack:** Services, Effect · **Runs:** Prod only

## Why

You can search for `orderId: 7`. You can't search for a sentence that is different every time. Headers and whole URLs carry tokens.

## ❌ Bad

```ts
logger.error("failed for " + userId);
```

```ts
logger.info({ headers: req.headers }, "request");
```

```ts
console.log("saved");
```

## ✅ Good

```ts
logger.error({ err, userId }, "payment failed");
```

```ts
Effect.logInfo("worker ready");
```

## Details

Require structured fields + static messages, and refuse logging `req.headers`, a whole request URL, or a field whose name ends in a secret (`authToken`, `x-api-key`) unless a redacting or hashing call hides it. A command may use `console` and the `log` of `@clack/prompts`, and a page `console.error` and `console.warn`.

Two options name fields that a log must have. Both are empty at first, and neither is about Effect's logs, which get their fields from `Effect.annotateLogs`:

- `requiredFields: ["orgId"]` is for each log.
- `requiredOnError: ["err"]` is for `.error()` and `.fatal()` alone. In Pino's `logger.error(err, "payment failed")` the error itself is the `err`, and so is `new Error("no card")` or `toError(problem)` there. Pino drops one that comes after the message, `logger.error("payment failed", err)`, so that is reported.

A spread counts for the fields that this file shows: `{ ...ctx }` has an `orgId` when `const ctx = { orgId }` is there, and hasn't when `ctx` comes from a parameter or another file. Write `{ ...ctx, orgId }` then.

`allowConsole: true` lets `console.log()` pass, for a command-line program.

`checkPages: true` holds the `console.error` and `console.warn` of a page to the rule as well, for a page whose console goes to a log of yours. A command may still print.
