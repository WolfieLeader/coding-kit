# Agent Guard (`agent-guard`)

A standalone Go binary that checks a shell command before a coding agent runs it, as an **optional** host-shell seatbelt for agents with PreToolUse shell hooks (such as Claude Code or Codex). It stops costly mistakes an honest agent makes with a plain command: a force push, a push to `main`, discarding uncommitted work, printing a secret, killing processes it did not start, a recursive delete of the home folder, a deploy, or a database reset. Each block says what to do instead.

> **Minimal, opt-in seatbelt:** `agent-guard` is strictly optional and intentionally kept light so fast multi-agent / swarm workflows do not stall on noisy prompts. Universal enforcement across all coding agents and humans lives in OS/container sandboxes, GitHub branch rulesets, `.githooks/`, least-privilege credentials, and `gitleaks`. If you want zero host-hook overhead in a sandboxed environment, omit the hooks and rely on `gitleaks` + branch rulesets + CI verification.

## Threat model: what it is and is not

`agent-guard` is a **fail-closed seatbelt for accidental and naive destructive commands, not an OS sandbox or security boundary**. It inspects the command or file-tool payload as written; it does not inspect scripts on disk, arbitrary interpreter payloads, or code a command cannot show, and it does not replace kernel-level isolation against an adversarial process. When you need a real security boundary, run the session inside a container or virtual machine. Other layers hold their own jobs: `.githooks/` (`commit-msg` refuses attribution trailers, `pre-push` refuses pushes to `main` and runs checks), server-side branch protection rulesets, least-privilege credentials, `gitleaks`, and human diff review.

It parses commands with [`mvdan.cc/sh/v3`](https://pkg.go.dev/mvdan.cc/sh/v3) v3.15.0, its only dependency. It reads `.git/HEAD` and refs as files, and runs `git ls-files` only to learn which files git tracks or ignores: when `git add` stages a folder, and when a search reaches a repository.

## Install

```sh
go install github.com/WolfieLeader/coding-kit/guard/cmd/agent-guard@<tag-or-commit-sha>
```

## Wire it in

### Claude Code

In a settings file, such as `.claude/settings.json`. A skill's injected commands skip `PreToolUse`, so the guard goes on `PreSkillShellCommand` too. `PreSkillShellCommand` needs Claude Code v2.1.332 and `onFailure` v2.1.295.

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell|Read|NotebookRead|Grep|Edit|Write|MultiEdit|NotebookEdit",
        "hooks": [
          { "type": "command", "command": "agent-guard", "args": ["--grep-skips-ignored"], "timeout": 10, "onFailure": "block" }
        ]
      }
    ],
    "PreSkillShellCommand": [
      {
        "matcher": "Bash|PowerShell",
        "hooks": [
          { "type": "command", "command": "agent-guard", "args": ["--grep-skips-ignored"], "timeout": 10, "onFailure": "block" }
        ]
      }
    ]
  }
}
```

`--grep-skips-ignored` tells the guard that `grep` skips what `.gitignore` lists: on macOS, Linux, and WSL, Claude Code's shell runs `grep` as an embedded ugrep that does, and reads hidden files ([tools reference](https://code.claude.com/docs/en/tools-reference#glob-tool-behavior)). Without it, as for Codex, `grep -r` is judged as GNU grep, which reads ignored files.

`"onFailure": "block"` blocks the command when the hook fails to start, crashes, or times out ([hooks](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails)). The guard reads POSIX shell only, so it blocks every `PowerShell` command; leave `PowerShell` out of the matchers to let those run unchecked.

### `.codex/hooks.json`

In `~/.codex/hooks.json` or a trusted project's `.codex/hooks.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "^(Bash|apply_patch)$",
        "hooks": [
          { "type": "command", "command": "agent-guard", "timeout": 10 }
        ]
      }
    ]
  }
}
```

Hook scope and fail behavior:

- Exit 2 blocks a matched tool call ([hooks docs](https://developers.openai.com/codex/hooks)); do **not** add an `onFailure` field to `.codex/hooks.json` or `.codex/config.toml` (it is not a supported schema field there). Because Codex treats non-exit-2 hook failures (missing binary or timeout) as non-blocking, rely on OS/container sandboxing, `.githooks/`, and branch protection alongside the hook.
- Matching `^(Bash|apply_patch)$` lets `agent-guard` inspect both shell commands and Codex `apply_patch` file edits (checking every `Add`/`Update`/`Delete`/`Move to` file target against protected and secret paths). Non-shell file reads outside `Bash` are still governed by OS/container sandboxing.

### `.agents/hooks.json` (Antigravity)

`agent-guard` natively recognizes `toolCall` (`run_command`, `read_file`, `edit_file`, `write_file`) payloads and emits `{"decision":"allow"}` or `{"decision":"deny","reason":"..."}` on stdout:

```json
{
  "agent-guard": {
    "PreToolUse": [
      {
        "matcher": "run_command|read_file|edit_file|write_file",
        "hooks": [
          { "type": "command", "command": "agent-guard", "timeout": 10 }
        ]
      }
    ]
  }
}
```

### OpenCode (`.opencode/plugins/agent-guard.ts`)

Forward `bash` commands in `tool.execute.before` to `agent-guard --command` and throw on exit 2:

```typescript
import { execFileSync } from "node:child_process";

export default {
  async server() {
    return {
      "tool.execute.before": async (input: { tool: string }, output: { args?: { command?: string } }) => {
        if (input.tool !== "bash" || typeof output.args?.command !== "string") return;
        try {
          execFileSync("agent-guard", ["--command", output.args.command], { stdio: "pipe", encoding: "utf8" });
        } catch (err: unknown) {
          const reason = typeof err === "object" && err !== null && "stderr" in err ? String(err.stderr).trim() : "blocked by agent-guard";
          throw new Error(reason);
        }
      },
    };
  },
};
```

### Pi / OMP (`.pi/extensions/agent-guard.ts`)

Forward `bash` calls in `pi.on("tool_call", ...)` to `agent-guard --command` and return `{ block: true, reason }` on exit 2:

```typescript
import { execFileSync } from "node:child_process";

export default function (pi: { on: (event: string, fn: (ev: { toolName: string; input?: { command?: string } }) => unknown) => void }) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash" || typeof event.input?.command !== "string") return;
    try {
      execFileSync("agent-guard", ["--command", event.input.command], { stdio: "pipe", encoding: "utf8" });
    } catch (err: unknown) {
      const reason = typeof err === "object" && err !== null && "stderr" in err ? String(err.stderr).trim() : "blocked by agent-guard";
      return { block: true, reason };
    }
  });
}
```

### By hand

```sh
agent-guard --command 'git push --force origin feat/x'
# agent-guard [git]: git push --force can overwrite others' commits; use --force-with-lease
```

## Fail-closed contract

- Exit 0 allows. Exit 2 blocks, with one line on stderr: `agent-guard [<family>]: <reason>`. It never exits 1, which hooks treat as a non-blocking error.
- Bad JSON, an empty payload, a `Bash` payload with no `tool_input.command`, an empty command, and an internal error also exit 2.
- It reads the payload's `cwd` for relative paths and the current branch. `Read`, `read_file`, `NotebookRead`, and `Grep` are checked against secret paths/globs; `Edit`, `edit_file`, `Write`, `write_file`, `MultiEdit`, and `NotebookEdit` are checked against both protected paths (`guard/**`, `.claude/**`, `.codex/**`, `.agents/hooks.json`, `.opencode/plugins/**`, `.pi/extensions/**`, `.githooks/**`, `.git/**`) and secret files. `Glob` and tools with no command, such as `WebFetch`, pass. For `toolCall` payloads (such as Antigravity's `.agents/hooks.json`), it prints `{"decision":"allow"}` or `{"decision":"deny","reason":"..."}` on stdout and exits 0.

## What it blocks

The default branch is `main`, `master`, or the branch a remote's `HEAD` points at (`refs/remotes/<remote>/HEAD`). The current branch is the one `.git/HEAD` names, or the one a `git checkout` or `git switch` earlier in the command moved to.

| Family | Blocks | Allows |
| --- | --- | --- |
| `git` | A push to the default branch in any refspec form (`main`, `HEAD:main`, `refs/heads/main`, `heads/main`), or with `HEAD`, `@`, or no refspec while on it, as after `git checkout main &&`; such a push after `checkout --detach`, `checkout -`, or `switch -t`, where the branch is unknown; deleting it (`--delete`, `-d`, `:main`, `:heads/main`); `--all`, `--mirror`, `--branches`, `--prune`. Unambiguous abbreviated long-option prefixes (`--mirr`, `--har`, `--no-verif`, `--for`, `--del`, etc.) expand before matching. `--force`, `-f`, or a `+` refspec on any branch. `reset --hard`; `clean -f`; `branch -D`, `-d -f`; `stash drop` and `clear`; `restore` of the working tree; `checkout -- <path>`, `checkout .`, `checkout <file>`; `checkout -f` and `switch -f` or `--discard-changes`; `worktree remove --force` or `-f`. `--no-verify`; `commit -n`; `-c`, `--config-env`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_PARAMETERS`, or mutating `git config` for `core.hooksPath`, `alias.*`, `remote.*`, `push.default`, `core.sshCommand`, `core.pager`, `core.fsmonitor`, `core.editor`, or `credential.helper`; `HUSKY=0`, `LEFTHOOK=0`, or pre-commit's `SKIP` on a git command, set before it, exported, or passed to `bash -c`; shell writes into `.git/hooks/`. | Commits on any branch; `git push -u origin feat/x`; `git switch -c feat/x && git push -u origin HEAD`; `--force-with-lease` on a feature branch; `push -n`; `push --tags`; `merge -n`; `restore --staged`; `checkout` and `restore` `--ours` or `--theirs`; `checkout main` beside a file named `main`; `clean -n`; `branch -d`; `stash pop`; `worktree remove`; `git config --get core.hooksPath`; `git config --get remote.origin.url`; `git config --get alias.co`; `HUSKY=0 npm ci`. |
| `github` | `gh pr merge`; `gh repo delete`, `archive`, `rename`, `edit`; `gh workflow run`, `enable`, `disable`; `gh release delete`, `delete-asset`, `upload`; `gh release create` without `--verify-tag` (or with `--verify-tag=false`), which creates a missing tag, or with a file operand after the tag, which it uploads; `gh release edit` with `--tag`, `--target`, `--draft`, `--prerelease` or `--latest`, alone or with `=` and any value, which move the tag or change which release users see as current; a `gh release create` or `edit` word the guard cannot read outside an option's value; `gh secret` and `gh variable` `set` and `delete`. `gh api` writes to `/merge`, `/merges`, `/dispatches`, `/protection`, `/rulesets`, `/git/refs`, `/contents/`, `/releases`, `/actions/secrets`, `/actions/variables`, or `/deployments`, a `PATCH` of `repos/{owner}/{repo}`, any `DELETE`, a GraphQL `mutation` that names `mergePullRequest`, `mergeBranch`, `createCommitOnBranch`, `enablePullRequestAutoMerge`, `updateRef`, `updateRefs`, `deleteRef`, `BranchProtectionRule`, `Ruleset`, `deleteRepository`, `updateRepository`, or `archiveRepository`, and `gh api graphql` with an uninspectable dynamic `-f`/`-F` field or unreadable `--input`. An approval as the user: `gh pr review --approve` (or `-a`, or `--approve=` with any value pflag does not read as false), a review or review event of `APPROVE` in any case through `gh api` or GraphQL, and `gh api` approvals of a workflow run or a deployment. A change to the `critical` label, which marks that the owner has read the diff: adding, removing, creating, renaming or deleting it, a `gh api` label write that replaces every label, a GraphQL label change by ID, and `gh label clone`. `gh ruleset` other than `list`, `view` and `check`. An AI attribution line (a `Co-Authored-By` trailer or generated-with footer, matching the commit-msg hook's pattern) in text `gh pr`, `gh issue` or `gh discussion` `create`, `edit`, `comment`, `review` or `revert`, `gh release create` or `edit` (`-t`, `-n`, `--notes`, `-F`, `--notes-file`) or `gh api` posts, from an option, a body or notes file, `@file`, or standard input; a body the guard cannot read, and one the same command can change before gh posts it. `gh alias set` and `import`, `gh extension exec`, and any `gh` command that is not gh's own, since an alias or an extension runs what the guard cannot see. | `gh pr create`, `view`, `checks`, `comment`, `review --comment`; `gh release create <tag> --verify-tag` with no file operand, and `gh release edit <tag>` with `-t`, `-n`, `-F`, `--notes-file` or `--discussion-category`, both with notes free of AI attribution; `gh run rerun`; `gh ruleset list`, `view`, `check`; `gh stack link` and `view`; any `gh` command with `--help`; `gh api` reads, GraphQL queries, and writes of comments, labels, and issues. |
| `secrets` | Printing or sending a secret file: as an operand, or the value attached to a short option, of `cat`, `bat`, `batcat`, `less`, `more`, `head`, `tail`, `tac`, `nl`, `rev`, `sed`, `awk`, `gawk`, `mawk`, `grep`, `egrep`, `fgrep`, `rg`, `ugrep`, `ag`, `ack`, `jq`, `yq`, `gojq`, `base64`, `xxd`, `od`, `hexdump`, `strings`, `diff`, `colordiff`, `sdiff`, `sort`, `uniq`, `cut`, `paste`, `column`, `fold`, `fmt`, `pr`, `expand`, or `iconv`; with `<`; `curl` sending one (`-d @.env`, `-F f=@.env`, `-F f=<.env`, `--form`, `-T`, `--upload-file`); `scp` copying one; `dd if=<secret>`; `openssl rsa`, `pkey`, `ec`, `dsa`, `pkcs8`, or `pkcs12` `-in` without `-noout`; `git show`, `diff`, `blame`, `grep`, `cat-file`, or `log -p` of `HEAD:.env` or `:0:.env`; a glob that picks secret files (`cat .env*`). Copying, moving, or linking one with `cp`, `mv`, `ln`, or `install` to a name that is not a secret file's. Handing out gh's token wherever it goes: `gh auth token`, `gh auth status -t`, `gh auth git-credential`, and `git credential fill` or a helper's `get`, which print the token `gh auth setup-git` stores. Printing every variable: `env` with no command, `printenv` with no name, `set`, `export`, `export -p`, `declare`, `declare -p` or `-x`, `typeset -p` or `-x`. Printing or sending a secret variable, one whose name holds `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `API_KEY`, `APIKEY`, `PRIVATE_KEY`, `CREDENTIAL`, `CREDENTIALS`, or `DATABASE_URL` at its end or before an `_`, or ends in `_KEY` (such as `OPENAI_KEY`, `GITHUB_TOKEN`, `AWS_SECRET_ACCESS_KEY`): `printenv NAME`, `declare -p NAME`, `typeset -p NAME`, `echo`/`printf` of `$NAME` or `${NAME}` to the terminal, or `curl` sending `$NAME` in a URL or request body/form field. Printing a credential to the terminal, or in a `$( )` that `echo` or `printf` prints: `gh auth token`, `gh auth status -t`, `op read`, `op item get --reveal`, `vault kv get`, `vault read`, `security find-*-password -w` or `-g`, `aws configure export-credentials`, `aws configure get` of a secret or token key, `aws secretsmanager get-secret-value`, `aws ssm get-parameter`, `get-parameters`, or `get-parameters-by-path` with `--with-decryption`, `gcloud auth print-access-token` and `print-identity-token`, `gcloud secrets versions access`, `az keyvault secret show`, `az account get-access-token`, `heroku config` and `config:get`, `sops -d` without `-i`, `docker compose config` without `--services`, `--volumes`, `--images`, `--profiles`, `--networks`, `--models`, `-q`, or `-o`, `terraform`/`tofu`/`terragrunt` `output`, `show`, `console`, `state pull`, and `state show`, `kubectl get secret` with `-o yaml`, `json`, `jsonpath`, `go-template`, `template`, `custom-columns`, or `--template`. A recursive search that reaches a secret file git does not track: `grep -r` (which reads what `.gitignore` lists, unless `--grep-skips-ignored`), `rg` (which reads non-hidden files git does not ignore), `rg --hidden`, `-uu`, or `--no-ignore --hidden`, unless an exclude skips it. A tracked file is already shared with everyone who has the repository; finding a committed secret is a secret scanner's job, such as gitleaks. `git add` of a secret file, or `git add -A`, `.`, `--all`, or a folder when it would stage one `.gitignore` does not list, or when git cannot list the untracked files. `Read`, `NotebookRead`, `Grep`, `Edit`, `Write`, `MultiEdit`, and `NotebookEdit` of a secret file, and a `Grep` glob such as `.env*`. | `cat .env.example`; `source .env`; `vim .env`; `sed -i 's/^PORT=.*/PORT=4000/' .env`; `ls`, `stat`, `test`, `touch`, `chmod`, `rm`, `wc`, `file`; `grep -q KEY .env`; `cp .env .env.backup`; `docker run --env-file .env`; `openssl x509 -in cert.pem -noout -text`; `curl --cert c.pem`; `curl -H "Authorization: Bearer $API_TOKEN" ...`; `scp -i ~/.ssh/id_ed25519 f host:`; `dd if=/dev/zero of=test.img`; `printenv HOME`; `declare -p HOME`; `echo ${#API_TOKEN}`; `echo "$GITHUB_TOKEN" \| gh auth login --with-token`; `echo "$MAX_TOKENS"`; `heroku config:get DATABASE_URL -s >> .env`; `env NODE_ENV=test go test`; `op item get github`; `docker compose config --services`; `kubectl get secret -o name`; `rg TODO` over a tracked `cert.pem`; `rg TODO src`; `git ls-files \| rg x`; `git rm --cached .env`; `git check-ignore .env`. |
| `rm` | `rm -r`, `rimraf`, `find … -delete`, and `find … -exec rm -r {}` with no narrowing test or with match-all predicates (`-name '*'`, `-name '?*'`, `-path './*'`, `-regex '.*'`, etc.), of `/`, `/*`, a top-level folder, `~`, `$HOME`, `~/*`, a folder directly in the home folder, the folder the command started in or a parent (`.`, `*`, `..`), a `.git` folder, or a `.claude` or `.codex` folder; a path it cannot read (`rm -rf "$DIR"`), since an empty variable can make it `/`; a name without a slash, or a path through `..`, after a `cd` the guard cannot read (`cd $Y && rm -rf Documents`), since an empty `$Y` makes it the home folder. | `rm -rf node_modules dist`; `cd dist && rm -rf *`; `for d in dist build; do rm -rf "$d"; done`; `rm -rf ~/.cache/go-build`; `rm -rf /tmp/build`; `rm -rf "$(mktemp -d)"`; `find . -name '*.log' -delete`; `find .claude -name '*.tmp' -delete`; `find . -name node_modules -type d -prune -exec rm -rf {} +`. |
| `ops` | `terraform`, `tofu`, `terragrunt` `apply`, `destroy`, `import`, `taint`, `force-unlock`, `state rm`, `mv`, `push`, `workspace delete`, `run-all apply`, `destroy`, `apply-all`, `destroy-all`. `kubectl` `apply`, `create`, `delete`, `edit`, `patch`, `replace`, `scale`, `set`, `drain`, `cordon`, `exec`, `cp`, `run`, `debug`, `rollout restart`, `undo`. `helm` `install`, `upgrade`, `uninstall`, `rollback`, `delete`, `push`. `helmfile apply`, `sync`, `destroy`. `argocd app` `sync`, `delete`, `rollback`, `set`. `aws`, `gcloud`, `az` commands whose verb changes resources (`delete-*`, `create`, `deploy`, `update`, `rm`), `aws s3 rm`, `mv`, `rb`, `mb`, and `cp` or `sync` to `s3://`; `gsutil rm`, `rb`, `mv`. `cdk deploy`, `destroy`; `pulumi up`, `destroy`; `sam deploy`; `serverless deploy`; `fly deploy`, `apps destroy`, `secrets set`, `unset`; `firebase deploy`; `vercel --prod`, `promote`, `rm`, `env rm`; `netlify deploy --prod`; `railway up`; `wrangler deploy`, `publish`, `pages deploy`, `versions deploy`, `secret put`, `secret bulk`, `secret delete`, `delete`, `rollback`, `r2 bucket delete`, `kv namespace delete`, `kv:namespace delete`, `kv key delete`, `kv:key delete`, `d1 delete`, `d1 execute --remote`, `d1 migrations apply --remote`, `dev --remote`; `cf deploy`, `workers secrets update`, `d1 query`, `d1 raw` without `--local`; `alchemy apply`, `destroy`, `state`; `pscale` mutating `database`, `branch`, `deploy-request`, `password`, `service-token`, `backup` subcommands, `shell`, and `connect`; `heroku apps:destroy`, `pg:reset`. `npm`, `pnpm`, `yarn`, `bun`, `cargo`, `poetry` `publish`; `npm unpublish`, `deprecate`, `dist-tag add`, `rm`; `cargo` and `gem` `yank`; `changeset` and `lerna` `publish`; `mvn deploy`; `gradle publish` and `:app:publish`; `dotnet nuget push`; `twine upload`; `uv publish`; `gem push`; `docker push`, `image push`, `compose push`, `build --push`; `docker-compose push`; `goreleaser release` without `--snapshot`. `prisma migrate reset`, `db push --force-reset` or `--accept-data-loss`; `drizzle-kit push`; `supabase db reset --linked`, `db push`; `rails` and `rake` `db:drop`, `db:reset`, `db:schema:load`, `db:purge`, `db:migrate:reset`, `db:rollback`; `manage.py flush`, `migrate <app> zero`; `sequelize db:drop`; `typeorm schema:drop`; `flyway clean`; `liquibase dropAll`; `alembic downgrade`; `goose down`, `reset`; `migrate down`, `drop`; `dbmate drop`, `down`, `rollback`; `dropdb`; `DROP DATABASE`, `SCHEMA`, or `TABLE`, `ALTER DATABASE`, `SCHEMA`, or `TABLE`, `TRUNCATE`, and `DELETE` or `UPDATE` without `WHERE` in `psql`, `mysql`, or `mariadb` words, a here-document, or an `echo` piped in (with SQL `--` and `/* */` comments stripped and single-quoted string literals ignored); `db.dropDatabase()` and `.drop()` in `mongosh` or `mongo` `--eval`; `redis-cli flushall`, `flushdb`; `docker compose down -v`; `docker volume rm`, `prune`; `docker system prune`. `ssh` with a command. Package runners (`npx`, `bunx`, `pnpx`, `pnpm dlx`, `yarn dlx`, `npm exec`, `bun x`) strip `@<version>` suffixes before dispatch, and leading flag+value pairs (such as `kubectl --as admin`, `npm --tag next`) are skipped before subcommands. | `terraform plan`, `state list`; `kubectl get`, `logs`, `diff`, `apply --dry-run`; any of these tools with `--help`, `-help`, or `-h`, and an `aws` command that ends in `help`; `helm template`, `lint`; `helmfile diff`; `aws s3 ls`, `cp` from `s3://`; `aws sts get-caller-identity`; `aws athena start-query-execution`; `gsutil ls`; `cdk synth`, `diff`; `vercel`; `netlify deploy`; `wrangler dev`, `deploy --dry-run`, `d1 migrations apply --local`; `pscale database list`, `branch show`, `deploy-request list`, `diff`; `npm publish --dry-run`; `npm dist-tag ls`; `gradle publishToMavenLocal`; `docker build`; `prisma migrate dev`, `deploy`; `drizzle-kit generate`, `migrate`; `manage.py migrate`; `flyway migrate`; `goose up`; `psql -c 'SELECT 1'`; `psql -c "SELECT 'DELETE FROM x'"`; `psql -c 'DELETE FROM users WHERE id = 1'`; `docker compose down`; `ssh host`. |
| `process` | `pkill`, `killall`, `kill-port`, `fuser -k`/`--kill`, `taskkill /IM`/`/FI`, `kill -1`/`0` (broadcast/process-group), `kill 1` (PID 1), and `kill` targeting PIDs from a process search (`pgrep`, `pidof`, `lsof`, `ps`, `ss`, `netstat`, `fuser`, `jps`), including through `sudo`/`env`/`timeout`, pipelines, `xargs`, and nested `sh -c`. | `kill <pid>`, `kill -TERM <pid>`, `kill -9 <pid>`, `kill -0 <pid>`, `kill -l`, `taskkill /PID <pid>`, read-only `pgrep`/`lsof`/`ps`/`fuser`. |
| `self-protection` | Shell writes (redirects, `rm`, `mv`, `cp`, `ln`, `tee`, `sponge`, `sed -i`, `perl -i`, `yq -i`, `chmod`, `truncate`, `install`, `unlink`, `dd of=`, `curl -o`/`--output`/`-O`, `wget -O`/`-P`, `rsync`, `git rm`/`mv`) and file-edit tool writes (`Edit`, `edit_file`, `Write`, `write_file`, `MultiEdit`, `NotebookEdit`) to the guard's binary, `guard/**`, `.claude/**`, `.codex/**`, `.agents/hooks.json`, `.opencode/plugins/**`, `.pi/extensions/**`, `.githooks/**`, or `.git/**`; `git rm -r` of a `.claude` or `.codex` folder. | Reading them; editing `.agents/skills/**` or non-protected source files (including nested paths like `src/guard/helper.go`); `git rm --cached`. A worktree Claude Code makes under `.claude/worktrees/<name>/` is a checkout: its source files are writable, and its own `.claude`, `.git`, `.githooks`, `guard`, and guard binary are protected like the main checkout's. |
| `parse` | A command it cannot parse; `bash -c` or `eval` code nested more than 4 levels; more than 16 wrappers around one command. | Every command it can read. |

### Secret files

<!-- TestReadmeSecretNames keeps these lists equal to secrets.go. -->

- Names: `.netrc`, `.git-credentials`, `.pgpass`, `.npmrc`, `.pypirc`, `.vault-token`, `credentials.json`, `kubeconfig`, `.envrc`, `id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`, `id_ecdsa_sk`, `id_ed25519_sk`, `credentials.tfrc.json`, `application_default_credentials.json`, `.my.cnf`, `.s3cfg`.
- Names alone or with a suffix, such as `.env.local`: `.env`, `.dev.vars`.
- Endings: `.pem`, `.key`, `.p12`, `.pfx`, `.p8`, `.jks`, `.keystore`, `.tfvars`, `.tfstate`, `.tfstate.backup`, `.ppk`.
- Paths ending in: `/.aws/credentials`, `/.docker/config.json`, `/.kube/config`, `/.config/gh/hosts.yml`, `/.cargo/credentials.toml`, `/.cargo/credentials`, `/.gem/credentials`, `/.claude/.credentials.json`, `/.codex/auth.json`.
- Folders in the home folder: `.gnupg`, `.password-store`, `.config/gcloud`, `.aws/sso`, `.aws/cli`.
- Templates, which pass: `.example`, `.sample`, `.template`, `.dist`, `.tpl`.
- Also `service-account*.json`, any file in a `.secrets` folder, and any file in an `.ssh` folder but `*.pub`, `*.conf`, those in `config.d` or `conf.d`, and these: `config`, `known_hosts`, `known_hosts.old`, `authorized_keys`, `authorized_keys2`, `allowed_signers`.

Names match case-insensitively, after `~`, `$HOME`, and symlinks resolve.

## How it reads a command

It visits every command the shell would run: lists, pipelines, subshells, `{ }`, `if`, `while`, `for`, `case`, function bodies where they are declared, `$( )`, backticks, and process substitution. It parses with bash's grammar, and with zsh's when bash's fails (`ls src/**/*.ts(N)`). A `for` loop over at most 16 words it can read runs its body once per word with the variable set. It expands each word with the variables the command itself sets and `HOME`, globs against the file system, and the output of `git branch --show-current`, `git rev-parse --abbrev-ref HEAD`, `git rev-parse --show-toplevel`, `pwd`, and `mktemp`, alone or with `2>/dev/null`. A word it cannot expand blocks only where a rule needs its value, as the branch of a push or the path of `rm -r`. It follows `cd`, `pushd`, `popd`, `git -C`, `env -C`, and `git checkout` and `git switch`, and reads the branch from `.git/HEAD`, through a worktree's `.git` file.

It sees through `env`, `command`, `builtin`, `exec`, `time`, `nice`, `nohup`, `sudo`, `doas`, `timeout`, `stdbuf`, `xargs`, `watch`, `dotenv`, `find -exec`, `-execdir`, `-ok`, and `-okdir`, `npx`, `bunx`, `pnpx`, `uvx`, `npm exec` and `x`, `pnpm exec` and `dlx`, `yarn exec` and `dlx`, `bun x`, `uv run`, a tool run by `pnpm`, `yarn`, or `bun` with or without `run` (`pnpm drizzle-kit push`), `python` and `python3` running `-m module` or a `.py` script (`python manage.py flush`), `docker exec`, and `docker compose exec` and `run`. Launchers that set up an environment run the command after their first `--`, or after their options when there is none: `bundle exec`, `poetry run`, `pipenv run`, `aws-vault exec`, `doppler run`, `op run`, `infisical run`, `dotenvx run`, `mise exec` and `x`, `asdf exec`, `devbox run`, and `nix develop` and `shell` with `-c` or `--command`. It re-reads the code of `sh`, `bash`, `zsh`, and `dash` `-c`, or their input from a here-document, a here-string, or an `echo` piped in when they run no script, and of `eval`, up to 4 levels deep, with the variables the command set.

## Limits

- Scripts on disk are not read: `bash deploy.sh`, `./deploy.sh`, and `make deploy` run what the file says.
- `eval` or `sh -c` of a string it cannot read, such as `eval "$(pyenv init -)"`, is allowed; so are the commands that string runs.
- An operand it cannot read is allowed in a read or a write (`cat "$f"`, `sed -i … $(rg -l x)`); words `xargs` adds are unknown, so `find . | xargs rm -rf` passes.
- Aliases and functions from shell startup files are not read: `gpf` is an unknown program, not `git push --force`.
- Code given to an interpreter (`python -c`, `node -e`) and SQL in a file (`psql -f`) or a variable are not read.
- Only the programs listed under `secrets` count as printing a file: `vim .env`, `python3 parse.py .env`, and `gpg -d` pass. Only short options' attached values count as reads: `--input=.env` passes. `curl` counts only `@file`, `-T`, and `--upload-file`.
- A secret variable or a credential printed to a pipe, a file, or a `$( )` passes, as in `echo "$TOKEN" | docker login --password-stdin`, unless `echo` or `printf` prints the `$( )`; so does one printed in a `{ }`, `( )`, or other compound command whose output goes to a pipe or a file, and a variable whose name does not match the list. `kubectl get secret -o yaml` and gh's token block wherever their output goes.
- A `for` loop over more than 16 words or a word it cannot read, or past 256 loop and `find -exec` walks in one command, runs once with the variable unknown.
- A `git checkout` or `git switch` inside a subshell, `$( )`, or `bash -c` is forgotten after it. `cd -` and `OLDPWD` leave the directory unknown; `GIT_DIR` is not read. `env -S` strings are not split.
- `git rm -rf .`, `git reflog expire`, and `git update-ref` pass. Without `refs/remotes/<remote>/HEAD`, a default branch named other than `main` or `master` is not known.
- `mv ~ …` passes: only deletes are judged. The working-directory rule covers the folder the command started in and its parents; after `cd` into another folder, `rm -rf *` there passes.
- `docker inspect` passes, though it prints a container's environment.
- `gh` help is `--help` only: `-h` is `--hostname` for `gh`, as `-h` is the host for `redis-cli` and `dropdb`.
- The `Grep` tool's search of a folder is not walked, and a brace glob in its `glob`, such as `*.{env,pem}`, is not expanded.
- `rg` in a repository is judged by the files `git ls-files --others --exclude-standard` lists, so `.ignore` and `.rgignore` are not read; `rg -t` and `--files` are not judged. Outside a repository, and for GNU `grep -r` and `rg -u`, the guard walks at most 20,000 entries, skipping `.git` and `node_modules`, and blocks past that; it asks git about at most 16 repositories in one search.
- `grep -r` is judged as GNU grep, or with `--grep-skips-ignored` as Claude Code's ugrep; a `grep` that is neither, such as a Claude Code version without the embedded one, can read what the guard did not expect.
- A symlink is followed when it exists as the hook runs; a link loop is read as the path itself.
- `ssh` with a command and `kubectl exec` are blocked whatever the command; `docker exec` commands are read.
- Codex hook failures other than exit code 2 (such as a missing binary or hook timeout) fail open; wire `^(Bash|apply_patch)$` for shell and patch checks, and pair it with OS/container sandboxing, `.githooks/`, and branch protection.
