# GitHub Actions rules

Each check of [`check-workflows.ts`](scripts/check-workflows.ts): why it's there, what it reports, and what to write instead. [zizmor's and actionlint's rules](#rules-of-other-tools) are at the end.

`go test ./kits/github-actions/` runs every example. Each shows only the lines that matter, and leaves out a workflow's `on`, `permissions` and `concurrency`.

## pin-parity

A tag can move, so an action is pinned to its commit. Two workflows that use two versions of it, or of Node, test one thing and ship another.

❌ CI tests with Node 26, and the release builds with Node 24:

```yaml
# .github/workflows/ci.yml
jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: "26"
# .github/workflows/release.yml
jobs:
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: "24"
```

✅ Read the version from one file:

```yaml
# .github/workflows/ci.yml
jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .node-version
# .github/workflows/release.yml
jobs:
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .node-version
```

✅ To test on every version you support, use a matrix:

```yaml
# .github/workflows/ci.yml
jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    strategy:
      matrix:
        node: ["22", "26"]
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: ${{ matrix.node }}
```

## timeout-minutes

A step that hangs keeps its runner for 6 hours, and the pull request waits with it.

❌ No limit:

```yaml
jobs:
  test:
    runs-on: ubuntu-24.04
    steps:
      - run: make test
```

✅ A little more than the longest run takes:

```yaml
jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - run: make test
```

## update-bot

This one is a choice: the kit updates with Renovate, and two bots open every pull request twice. Dependabot's security alerts need no file, and keep working.

❌ Dependabot opens the updates:

```yaml
# .github/dependabot.yml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

✅ Renovate does. Copy [`templates/renovate.json`](templates/renovate.json): it also lets a release wait 7 days, and a security fix not at all. pnpm's `minimumReleaseAge` of 1 day stays beside it, for each install and for the dependencies of dependencies:

```json
// renovate.json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["config:best-practices"]
}
```

## cache-key-arch

A binary restored on another architecture may fail to start. Include `runner.arch` or `matrix.arch` in the key and every restore prefix.

❌

```yaml
jobs:
  test:
    timeout-minutes: 5
    steps:
      - uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0
        with:
          path: tools
          key: tools-all
```

✅

```yaml
jobs:
  test:
    timeout-minutes: 5
    steps:
      - uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0
        with:
          path: tools
          key: tools-${{ runner.arch }}
```

## caller-permissions

A called workflow cannot raise its caller’s permissions. A job-level map replaces the workflow defaults. A caller that sets no permissions gets the repository's default, which no file says, so the check skips it.

❌

```yaml
# .github/workflows/ci.yml
jobs:
  call:
    permissions: {}
    uses: ./.github/workflows/build.yml
# .github/workflows/build.yml
jobs:
  build:
    timeout-minutes: 5
    permissions:
      contents: read
```

✅

```yaml
# .github/workflows/ci.yml
jobs:
  call:
    permissions: { contents: read }
    uses: ./.github/workflows/build.yml
# .github/workflows/build.yml
jobs:
  build:
    timeout-minutes: 5
    permissions:
      contents: read
```

## secret-variable

A variable can appear unmasked in logs. Give each secret a distinct name.

❌

```yaml
env:
  KEY: ${{ secrets.ORDER_KEY }}
  MODE: ${{ vars.ORDER_KEY }}
```

❌ A fallback of one name is reported on purpose. When the secret is missing, it takes the variable, and nothing says so. The value is then in the logs, and whoever may read the settings can read it:

```yaml
env:
  KEY: ${{ secrets.ORDER_KEY || vars.ORDER_KEY }}
```

✅

```yaml
env:
  KEY: ${{ secrets.ORDER_KEY }}
  MODE: ${{ vars.ORDER_MODE }}
```

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| zizmor | [`zizmor-audits`](decisions.yaml) | [zizmor's audits](https://docs.zizmor.sh/audits/) |
| actionlint | [`actionlint-checks`](decisions.yaml) | [actionlint's checks](https://github.com/rhysd/actionlint/blob/v1.7.12/docs/checks.md) |
