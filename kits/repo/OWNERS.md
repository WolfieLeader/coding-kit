# Owners

Who owns each concern, for a person or an agent who is about to write a helper, a parser, a wrapper or a cache. Look here first.

**The one rule:** extend the canonical owner; never mirror or duplicate locally. A copy misses the next fix.

| Concern | Owner file | Entry points |
| --- | --- | --- |
| `auth` | `src/auth.ts` | `hashPassword`, `verifyPassword`, `constantTimeEqual` |
| `cache` | `src/cache.ts` | `createKeyedCache`, then `getOrLoad` and `invalidate` |
| `env` | `src/runtime/env.ts` | `requireString`, `optionalString`, `requireInt`, `requireUrl`, `isCi` |
| `db` | `src/db.ts` | `buildPgPoolConfig` |
| `urls` | `src/runtime/safe-url.ts` | `safeUrl`, `safeRedirectPath` |
| `errors` | `src/runtime/errors.ts` | `Result`, `AppError`, `isAppError` |

The rows show the templates of `coding-kit`. Put your own files and functions in them, and delete a row that you have no code for.

- **The owner can't do what you need:** add it there, with a test, and call it from there. Is the owner in another package or repository? Stop, and file an issue there.
- **Two files do the same job:** keep one, move the callers to it, and delete the other.
- **A concern moves, or gets its first owner:** change the row in the same pull request.
- **A row that a check can hold** gets one. An import rule, for example, lets only `src/db.ts` import the driver.
