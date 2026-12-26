# Working with `tear`

How to keep what a `tear` run finds. The package's own skill, `node_modules/@anomaly/tear/skills/tear/SKILL.md`, explains how to write the test.

- **Replay a failure twice:** `npx tear test FILE --replay TOKEN --twice`. When the two runs differ, the test reads a real clock or randomness: pass them in, and don't call the bug found yet.
- **Keep it:** `npx tear pin FILE TOKEN` records it in `tear.pins.json`, and `npx tear export --pins --runner vitest` writes the pins as plain tests. CI runs the same with `--check`, which fails when they are out of date.
- **A bug that waits for its fix** is `knownBug("name", { issue })`. The runs go on past it, and nobody weakens the assertion. Remove it with the fix.
- **Exit code `2` is inconclusive,** not a pass: `0` passed, `1` found a failure, `3` is a wrong call or a missing tool, which `npx tear doctor` names.
- **No shadow model:** don't write the logic a second time to compare with. Assert what the real code shows, such as "no task is claimed twice".
