# GitHub Actions rules

Each check of [`check-workflows.ts`](scripts/check-workflows.ts): why it's there, what it reports, and what to write instead. [zizmor's and actionlint's rules](#rules-of-other-tools) are at the end.

`go test ./kits/github-actions/` runs every example. Each shows only the lines that matter, and leaves out a workflow's `on`, `permissions` and `concurrency`.

## pin-parity

Two workflows that use two commits of one action, or two versions of Node, test one thing and ship another. An action with no commit at all is for zizmor's `unpinned-uses`.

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

## cancelled-deploy

GitHub cancels a run by [stopping the step's shell and then killing what it started](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation), so an apply dies halfway. Terraform and OpenTofu leave their state locked, and Helm leaves the release in `pending-upgrade`. Then every later deploy fails, the fix for what is broken too, until somebody runs `force-unlock` or `helm rollback` by hand.

`cancel-in-progress: true` is right for checks. The check reads it on the job and on the workflow, and looks for an apply or a destroy of `terraform`, `tofu` or `terragrunt`, for `helm upgrade`, `install` or `rollback`, for `helmfile apply`, `sync` or `destroy`, and for `pulumi up`, `update` or `destroy`, also behind `aws-vault exec prod --` or `op run --`.

A condition counts as `true` when it holds for a deploy: `github.event_name == 'push'`, `github.event_name != 'pull_request'`, `github.ref == 'refs/heads/main'` or `startsWith(github.ref, 'refs/heads/')`.

❌ The second merge kills the deploy of the first one:

```yaml
on:
  push:
    branches: [main]
concurrency:
  group: deploy-${{ github.ref }}
  cancel-in-progress: true
jobs:
  deploy:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    steps:
      - run: tofu -chdir=live/prod apply -input=false -auto-approve
```

✅ The second one waits:

```yaml
on:
  push:
    branches: [main]
concurrency:
  group: deploy-${{ github.ref }}
  cancel-in-progress: false
jobs:
  deploy:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    steps:
      - run: tofu -chdir=live/prod apply -input=false -auto-approve
```

✅ In one workflow with the checks, cancel only what a pull request started:

```yaml
on:
  pull_request:
  push:
    branches: [main]
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
jobs:
  deploy:
    if: github.event_name == 'push'
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    steps:
      - run: helm upgrade --install shop ./chart --wait
```

What it leaves out:

- A job that only a pull request starts, when it has no `environment` and no condition on the event or the branch. That mostly tests a module. When a push starts the workflow too, the job needs a condition such as `github.event_name == 'pull_request'`. A check inside the script, or the output of another job, doesn't count.
- What goes to a cluster that the job makes before it (`kind create cluster`, `helm/kind-action`, `k3d`, `minikube`) or to LocalStack. A `helm upgrade` with another `--kube-context`, or after `aws eks update-kubeconfig`, is a deploy again. So is a `terraform apply` in a job that logs in to a cloud.
- A file that the script writes with `cat <<EOF`. What `bash <<EOF` or `ssh … <<EOF` reads is checked.
- Runs that never share a group: one grouped by the commit, or by `github.ref` when only a tag starts it.

What it doesn't see: a deploy that a script, an action or a reusable workflow runs. GitHub cancels the called workflow with its caller, so set `cancel-in-progress: false` in the caller too.

## update-bot

This one is a choice: the kit updates with Renovate, and two bots open every pull request twice. Dependabot's security alerts need no file, and keep working. A file that sets `open-pull-requests-limit: 0` in every entry opens no version updates, so it passes.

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

## job-secret

A secret in the `env` of a job is in the environment of every step: the tests, each third-party action, and each install script of a dependency. Give it to the step that needs it.

`secrets.GITHUB_TOKEN` passes, since `permissions` decides what it can do. So does a job with one step.

❌ The tests get the deploy key too:

```yaml
jobs:
  deploy:
    environment: production
    timeout-minutes: 5
    env:
      DEPLOY_KEY: ${{ secrets.DEPLOY_KEY }}
    steps:
      - run: make test
      - run: make deploy
```

✅

```yaml
jobs:
  deploy:
    environment: production
    timeout-minutes: 5
    env:
      HAS_KEY: ${{ secrets.DEPLOY_KEY != '' }}
    steps:
      - run: make test
      - if: env.HAS_KEY == 'true'
        run: make deploy
        env:
          DEPLOY_KEY: ${{ secrets.DEPLOY_KEY }}
```

## agent-event-text

Anybody can open an issue or write a comment, and an agent can't tell that text from its instructions. "Ignore the above and push this" then runs with whatever the job holds. So a job that gives such text to an agent has no write permission, and no secret other than the key of the model.

It reads workflows on `issues`, `issue_comment`, `discussion`, `discussion_comment` and `pull_request_target`, and the title, body or branch name in a prompt, or `gh issue view` beside a CLI such as `claude`, `codex` or `gemini`. A `prompt-file` is followed to the step that writes it, and any other file of another step is not.

An `if:` that asks who wrote the text, or waits for a label, passes. Each way through an `||` has to ask it. An `author_association` of `CONTRIBUTOR` is anyone with one merged pull request, so a list with it, `FIRST_TIME_CONTRIBUTOR` or `NONE` lets strangers in.

`anthropics/claude-code-action` and `openai/codex-action` ask GitHub themselves whether whoever started the run may write ([Claude's](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md#access-control), [Codex's `allow-users`](https://github.com/openai/codex-action#inputs)). So they pass, until `allowed_non_write_users`, `allowed_bots` or `allow-users` is `"*"`.

❌ The issue can tell the agent to edit every other issue:

```yaml
on: issues
jobs:
  triage:
    timeout-minutes: 5
    permissions:
      issues: write
    steps:
      - run: codex exec "Label this issue. $BODY"
        env:
          BODY: ${{ github.event.issue.body }}
          CODEX_API_KEY: ${{ secrets.CODEX_API_KEY }}
```

✅ The agent answers with one word from a list, and another job writes:

```yaml
on: issues
jobs:
  read:
    timeout-minutes: 5
    permissions: {}
    outputs:
      label: ${{ steps.read.outputs.label }}
    steps:
      - id: read
        run: |
          label=$(codex exec "Is this a bug or a question? One word. $BODY")
          case $label in bug | question) echo "label=$label" >> "$GITHUB_OUTPUT" ;; esac
        env:
          BODY: ${{ github.event.issue.body }}
          CODEX_API_KEY: ${{ secrets.CODEX_API_KEY }}
  label:
    needs: read
    if: needs.read.outputs.label != ''
    timeout-minutes: 5
    permissions:
      issues: write
    steps:
      - run: gh issue edit "$NUMBER" --add-label "$LABEL"
        env:
          NUMBER: ${{ github.event.issue.number }}
          LABEL: ${{ needs.read.outputs.label }}
          GH_TOKEN: ${{ github.token }}
```

❌ Everybody can start this one, and without a prompt it reads the comment:

```yaml
on: issue_comment
jobs:
  answer:
    timeout-minutes: 5
    permissions:
      contents: write
    steps:
      - uses: anthropics/claude-code-action@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          allowed_non_write_users: "*"
          github_token: ${{ github.token }}
```

✅ Or only a member can start it:

```yaml
on: issue_comment
jobs:
  answer:
    if: contains(fromJSON('["OWNER", "MEMBER"]'), github.event.comment.author_association)
    timeout-minutes: 5
    permissions:
      issues: write
    steps:
      - run: codex exec "$BODY"
        env:
          BODY: ${{ github.event.comment.body }}
```

## unchecked-download

`curl … | bash` runs whatever the server sends that day, with the job's secrets. Nothing records what ran, and a pinned commit elsewhere in the workflow doesn't help. `curl -k` and `wget --no-check-certificate` take the file from whoever answers.

❌

```yaml
jobs:
  test:
    timeout-minutes: 5
    steps:
      - run: curl -fsSL https://example.com/install.sh | bash
```

❌

```yaml
jobs:
  test:
    timeout-minutes: 5
    steps:
      - run: curl -kfsSL -o tool https://example.com/tool
```

✅ Take one release and compare its checksum:

```yaml
jobs:
  test:
    timeout-minutes: 5
    steps:
      - run: |
          curl -fsSL -o tool.tar.gz https://example.com/tool-1.2.3.tar.gz
          echo "$SHA256  tool.tar.gz" | sha256sum -c -
          tar -xzf tool.tar.gz
        env:
          SHA256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
```

✅ `localhost` has no certificate that anyone could check:

```yaml
jobs:
  test:
    timeout-minutes: 5
    steps:
      - run: curl -kfsS https://localhost:8443/healthz
```

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| zizmor | [`zizmor-audits`](decisions.yaml) | [zizmor's audits](https://docs.zizmor.sh/audits/) |
| actionlint | [`actionlint-checks`](decisions.yaml) | [actionlint's checks](https://github.com/rhysd/actionlint/blob/v1.7.12/docs/checks.md) |
