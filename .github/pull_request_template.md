<!-- A reviewer reads this in ten seconds: one plain line each. Delete what doesn't apply, and every comment. -->

**What changes for people:** <!-- One sentence. "Nothing" is an answer. -->

<!-- Replace the next three with what `coding-kit pr-stats --base origin/main` prints. Never count by hand. -->

**Size:** `█████▓▓▓▓░` █ app +0 / -0 · ▓ tests +0 / -0 · ░ docs +0 / -0 · 0 files

| Area | App | Tests | Docs | Files |
| --- | --- | --- | --- | --- |
| `src/orders` | +0 / -0 | +0 / -0 | 0 | 0 |

**Read:** <!-- The one to three files that matter most, and why. -->

**Before:** <!-- What happened until now. -->

**After:** <!-- What happens instead. -->

<!-- Keep the map only when several components or the control flow change: 12 nodes at most. -->

```mermaid
flowchart LR
  client[Client] --> api[API] --> store[(Database)]
```

**Confidence:** <!-- High, medium or low, and the one thing that says so: a live check, a repro that failed before. -->

**Risk:** <!-- Who is hit if this is wrong, how you undo it, and what nobody checked. -->

<!-- Does a caller, a stored row or a setting have to change? Say what, on one line that starts with the tag: `Breaking: call /v2/orders, /v1/orders is gone`. The release brief of `check-pr.ts` collects these lines. -->

<details>
<summary>Checks run</summary>

<!-- At the commit that `git rev-parse HEAD` prints now. After another push, run them again or say what is old. -->

- Commit: `0000000000000000000000000000000000000000`
- `pnpm verify`: <!-- Passed or failed, and what it skipped. -->

</details>
