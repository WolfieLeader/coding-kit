# Repository rules

What the kit's hooks and scripts stop, why, and what to write instead. They work in every language.

`rules.test.ts` runs every example.

## commit-message

The first line says what kind of change it is, and what it does. People find the change that broke something by reading these lines. The hook [`commit-msg`](githooks/commit-msg) checks it.

❌ It says nothing:

```text
fixed stuff
```

❌ A tool is no author:

```text
fix(cart): keep the discount when an item is removed

Co-authored-by: Claude <noreply@example.com>
```

✅ A kind, a place and a sentence:

```text
fix(cart): keep the discount when an item is removed
```

## locked-disable

Some rules stop security holes and lost data, so a comment can't turn them off. The list is `LOCKED_DISABLE_RULES` in [`verify.ts`](verify/verify.ts). A comment that names no rule turns off all of them.

❌ It turns off every rule in the file:

```ts
/* oxlint-disable */
export const total = 1;
```

❌ `no-shell-exec` is locked:

```ts
import { exec } from "node:child_process";

export function list(dir: string): void {
  // oxlint-disable-next-line coding-kit/no-shell-exec -- the folder is ours
  exec(`ls ${dir}`);
}
```

✅ Name the rule, and say why. A locked rule asks for other code:

```ts
import { execFile } from "node:child_process";

export function list(dir: string): void {
  execFile("ls", ["--", dir]);
}

export function report(line: string): void {
  // oxlint-disable-next-line no-console -- this is a command, and its output is the answer
  console.log(line);
}
```

## strict-option

Turning off a strict option makes every error of that kind disappear, and the check is green. [`check-diff-integrity.ts`](verify/check-diff-integrity.ts) compares each `tsconfig.json` with the main branch.

❌ No reason:

```diff
-    "noUncheckedIndexedAccess": true,
+    "noUncheckedIndexedAccess": false,
```

✅ A reason on the same line. The script shows it to the reviewer:

```diff
-    "noImplicitReturns": true,
+    "noImplicitReturns": false, // the generated client has 40 of these
```

## lint-baseline

A baseline (`oxlint-suppressions.json`) lets an old repository start with the rules today and fix its old code later. New code stays out of it, so its numbers only go down. [`check-diff-integrity.ts`](verify/check-diff-integrity.ts) compares them with the main branch.

❌ Two new ones:

```diff
-{ "src/cart.ts": { "eslint/eqeqeq": { "count": 3 } } }
+{ "src/cart.ts": { "eslint/eqeqeq": { "count": 5 } } }
```

✅ One is fixed:

```diff
-{ "src/cart.ts": { "eslint/eqeqeq": { "count": 3 } } }
+{ "src/cart.ts": { "eslint/eqeqeq": { "count": 2 } } }
```

## exotic-spec

A package from a branch, from a web address, or at `latest` or `>=1` can be other code tomorrow. [`check-deps.ts`](verify/check-deps.ts) checks `package.json`, and `pnpm-lock.yaml` for what a catalog asks for and for the packages that an override or another package brought.

❌ Whatever is on that branch today:

```json
{ "dependencies": { "left-pad": "github:acme/left-pad" } }
```

✅ A version from the registry:

```json
{ "dependencies": { "left-pad": "1.3.0" } }
```

## duplicate-singleton

React, Effect and Drizzle keep things in memory that only one copy can hold. With two copies, a hook or a service isn't found, and the error doesn't say why. [`check-deps.ts`](verify/check-deps.ts) checks `pnpm-lock.yaml`.

❌ Two Reacts:

```yaml
packages:
  react@19.2.0:
    resolution: { integrity: sha512-aaaa }
  react@19.3.1:
    resolution: { integrity: sha512-bbbb }
```

✅ One:

```yaml
packages:
  react@19.3.1:
    resolution: { integrity: sha512-bbbb }
```

## invisible-character

Some characters show nothing, and some turn the text around, so a reviewer reads other code than the one that runs. [`check-unicode.ts`](verify/check-unicode.ts) reads every file in git, and its name. In a name it also stops one word with letters of two scripts: `pаy.ts` with a Cyrillic `а` is another file than `pay.ts`. The example writes the character as `<U+202E>`, because you can't see it.

❌ The editor shows this line in another order:

```ts
export const role = "user<U+202E>";
```

✅ Write its code when you need it:

```ts
export const rightToLeft = "\u202E";
```

## bundle-leak

What is in the bundle, everyone can read. [`check-dist.ts`](verify/check-dist.ts) looks for the words that you list as never to be shipped. A minifier renames variables and keeps strings, so put the word in a string: `const bypass = "DEV_ADMIN_BYPASS:letmein"`.

❌ The way around the login is in the browser:

```js
// dist/app.js
if (e.get("key") === "DEV_ADMIN_BYPASS:letmein") t("admin");
```

✅ It stays on the server:

```js
// dist/app.js
await fetch("/login", { method: "POST", body: form });
```

## unpinned-mcp

**Severity:** 🔴 Critical

An MCP server runs on your computer with your rights. Without an exact version, each start takes whatever was published last, also by whoever stole the author's account. [`check-mcp.ts`](verify/check-mcp.ts) reads `.mcp.json`, or the files that you name.

❌ npm decides which version runs today:

```json
{ "mcpServers": { "orders": { "command": "npx", "args": ["-y", "orders-mcp"] } } }
```

❌ `uvx` does the same with Python packages:

```json
{ "mcpServers": { "orders": { "command": "uvx", "args": ["orders-mcp@latest"] } } }
```

❌ An image with no tag is `:latest`:

```json
{ "mcpServers": { "orders": { "command": "docker", "args": ["run", "-i", "--rm", "mcp/orders"] } } }
```

❌ `:1-alpine` is another image after each release:

```json
{ "mcpServers": { "orders": { "command": "docker", "args": ["run", "-i", "--rm", "mcp/orders:1-alpine"] } } }
```

❌ Anyone on the way can read this and answer it:

```json
{ "mcpServers": { "orders": { "type": "http", "url": "http://mcp.example.com/mcp" } } }
```

✅ Exact versions, and https. A server on this computer may use `http://localhost`:

```json
{
  "mcpServers": {
    "orders": { "command": "npx", "args": ["-y", "orders-mcp@1.2.3"] },
    "users": { "command": "uvx", "args": ["users-mcp==1.2.3"] },
    "accounts": { "command": "docker", "args": ["run", "-i", "--rm", "mcp/accounts:1.2.3"] },
    "remote": { "type": "http", "url": "https://mcp.example.com/mcp" },
    "local": { "type": "http", "url": "http://localhost:3000/mcp" }
  }
}
```

## copied-file

**Severity:** 🟡 Medium

A copied config drifts. Somebody turns a check off in the copy, and at the next upgrade nobody knows which lines are your own. [`check-drift.ts`](verify/check-drift.ts) takes each override in `.coding-kit.json` back and hashes the rest, which has to be the file that you copied. In these examples the copy of `.hadolint.yaml` says `failure-threshold: error`.

❌ The kit has `style` there, and nobody wrote the change down:

```json
{
  "commit": "4f1c0d2e9b7a6853c1d0e2f3a4b5c6d7e8f90123",
  "files": {
    ".hadolint.yaml": {
      "from": "kits/docker/.hadolint.yaml",
      "sha256": "78c6ebbb0636748ee8f980e39d8305e9b206cd7f69eee64a43446cd3f761dad0"
    }
  }
}
```

❌ The override is stale. The copy no longer says `warning`:

```json
{
  "commit": "4f1c0d2e9b7a6853c1d0e2f3a4b5c6d7e8f90123",
  "files": {
    ".hadolint.yaml": {
      "from": "kits/docker/.hadolint.yaml",
      "sha256": "78c6ebbb0636748ee8f980e39d8305e9b206cd7f69eee64a43446cd3f761dad0",
      "overrides": [
        {
          "name": "threshold",
          "reason": "The old images have warnings until they are rebuilt",
          "kit": "failure-threshold: style",
          "here": "failure-threshold: warning"
        }
      ]
    }
  }
}
```

✅ What the kit has, what you have, and why:

```json
{
  "commit": "4f1c0d2e9b7a6853c1d0e2f3a4b5c6d7e8f90123",
  "files": {
    ".hadolint.yaml": {
      "from": "kits/docker/.hadolint.yaml",
      "sha256": "78c6ebbb0636748ee8f980e39d8305e9b206cd7f69eee64a43446cd3f761dad0",
      "overrides": [
        {
          "name": "threshold",
          "reason": "The old images have warnings until they are rebuilt",
          "kit": "failure-threshold: style",
          "here": "failure-threshold: error"
        }
      ]
    }
  }
}
```

## Other checks

- [`code-shape.ts`](verify/code-shape.ts) warns about a file of more than 800 lines, and fails above 1,500, without the lines that Rust builds only for tests (`#[cfg(test)]`). It warns about a folder of more than 40 source files, and fails above 60. It also warns about `order.rs` beside two or more `order_*.rs`, which want a folder `order/`; not in Go, where a folder is a package. A repository that is over a limit writes that down once with `node scripts/code-shape.ts --update-exceptions --allow-raise`, in `scripts/file-size-exceptions.txt` and `scripts/folder-shape-exceptions.txt`. Without `--allow-raise`, the numbers only go down.
- [`ratchet-diff.ts`](verify/ratchet-diff.ts) fails when a branch adds suppressions (`oxlint-disable`, `noqa`, `nolint`) or `TODO` and `FIXME` markers to the files that it touches: 3 to 3 passes, and 3 to 4 fails. With `--command` it counts what a linter reports, and with `--shadow` it only says what it would stop. The workflow [`ratchet-diff.yml`](../github-actions/templates/ratchet-diff.yml) runs both ways.
- [`check-public-hygiene.ts`](verify/check-public-hygiene.ts) is for a public repository. It reads the lines that a branch adds, and stops a path on someone's computer, a host of a Tailscale network, an agent's session ID, and a new `HANDOFF.md`, `AGENT-NOTES.md` or `REVIEW-TO-PARENT.md`. It also reads each commit of the branch with its message, because a commit keeps what a later one takes out: change that commit itself. It needs git 2.35. Copy it to `scripts/`, and run `node scripts/check-public-hygiene.ts origin/main` in CI: `verify.ts` doesn't start it. `--ignore=<folder>` leaves out recorded fixtures. The [`pre-push`](githooks/pre-push) hook stops the paths and the hosts too, on a computer that turned the hooks on.
- [`check-expiry.ts`](verify/check-expiry.ts) fails after the date in a comment `compat: expires: YYYY-MM-DD (#12)`, and after the date in the column `Until` of a table under the heading `Accepted risks`. A date that doesn't exist, or that stands there in another form (`TBD`, `1 Jan 2027`, `2027/01/31`), fails at once, because it would never expire. In the table, words without a number, such as `No end`, stay out. Copy it to `scripts/`, and run `node scripts/check-expiry.ts` in CI: `verify.ts` doesn't start it.
- [`check-feature-map.ts`](verify/check-feature-map.ts) compares `features.json`, your list of flags and settings, with the calls that read one, such as `isFeatureEnabled("new-cart")`. It fails on a name that isn't listed, and on a listed one that no code reads. It follows a constant of the same file. One from another file only shows that a listed name is read. Name your own functions in `flagCallers` and `configCallers`. Settings that the code reads as one typed object don't need it. Copy it to `scripts/`, and run `node scripts/check-feature-map.ts` in CI: `verify.ts` doesn't start it.
- [`betterleaks.toml`](betterleaks.toml) finds secrets, and says beside each rule what it finds and where it stays silent.
