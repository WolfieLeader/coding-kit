# no-blocking-kdf

Hash passwords with the async function.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Node or Bun + Service (prod)

## Why

The sync one stops the whole server while it runs. With 4 logins at once it stopped everything for 34 to 676 ms, and the async one for less than 2 ms.

## ❌ Bad

```ts
import { scryptSync } from "node:crypto";

export const hash = (password: string, salt: Buffer) => scryptSync(password, salt, 64);
```

```ts
export const hash = (password: string) => Bun.password.hashSync(password);
```

## ✅ Good

```ts
import { scrypt } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

export const hash = (password: string, salt: Buffer) => scryptAsync(password, salt, 64);
```

```ts
export const hash = (password: string) => Bun.password.hash(password);
```

## Details

Refuse `pbkdf2Sync`, `scryptSync`, `argon2Sync`, `Bun.password.hashSync`/`verifySync`, and `hashSync`/`verifySync`/`compareSync` of `@node-rs/argon2`, `bcrypt`, `@node-rs/bcrypt` and `bcryptjs`, inside functions. With 4 logins at once the first ones stalled the event loop for 34 to 676 ms, and their async forms for under 2 ms. `bcryptjs` is plain JavaScript, and its async forms still stop the server for 100 ms at a time, so the report names `@node-rs/bcrypt`.
