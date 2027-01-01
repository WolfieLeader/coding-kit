#!/usr/bin/env node
// The GitHub Actions kit's own checks of a repository's workflows.
//
// Copy into your repository (for example scripts/check-workflows.ts) and run
// with Node 26+ (no dependencies required):
//   node scripts/check-workflows.ts [.github] [--source-cache=<path>]
//
// It reads .github/workflows/*.y*ml, .github/actions/**/action.y*ml and
// .github/dependabot.y*ml, prints each finding as `file:line: rule: message`,
// and exits 1 when it finds any:
//   pin-parity       Every use of one `owner/repo` that is pinned to a commit has the same
//                    commit. Every literal toolchain version input in a step's
//                    `with:` (`go-version`, `node-version`, or `version` on a setup
//                    action) is the same for that action and input, and every literal
//                    container image is the same for that image repository.
//   timeout-minutes  Every job of a workflow sets `timeout-minutes`, except a job that
//                    calls a reusable workflow (`uses:`), where GitHub refuses the key.
//   cache-key-arch   Cache keys and restore prefixes distinguish CPU architectures.
//                    --source-cache names the one path that holds source files, for any CPU.
//   caller-permissions A local reusable workflow stays within the caller's grants. A caller
//                    that sets none gets the repository's default, which no file says.
//   secret-variable  No workflow reads a name as both a secret and a variable.
//   job-secret       No secret in the `env` of a job or a workflow, where every step gets it.
//   agent-event-text No job on an event that anyone can start gives the text of an issue, a
//                    comment or a pull request to an agent while it may write or holds a secret
//                    other than the key of the model.
//   unchecked-download No `run:` pipes curl or wget into an interpreter, or turns their
//                    certificate check off.
//   cancelled-deploy No job with `cancel-in-progress: true`, of its own or of its workflow, runs an
//                    apply or a destroy of Terraform, OpenTofu or Terragrunt, changes a Helm
//                    release, also through helmfile, or runs `pulumi up` or `destroy`. In a workflow
//                    that also runs on pull requests, only a job with an environment or a condition
//                    on the event or the branch counts: the others mostly test a module.
//   update-bot       No .github/dependabot.y*ml: the kit's pick for update pull requests
//                    is Renovate. One with open-pull-requests-limit: 0 in each entry passes,
//                    since it only says how security updates look.
//
// It reads YAML line by line, so it reads what a workflow writes in block style. The text of
// a block scalar (`run: |`) is skipped: a file that a step writes isn't this workflow. A job
// written as one flow mapping (`build: {runs-on: …}`) is not read. A job that is an
// alias (`test: *build`) repeats the job its anchor is on, which is checked there.
// A merge key (`<<: *defaults`) is not followed: GitHub does not support it, and
// actionlint reports it (rhysd/actionlint v1.7.12 parse.go:336), so the job is
// checked by the keys it writes itself.
//
// zizmor has one persona for every audit, so run it at the most cautious one and pipe its
// JSON here, which keeps each audit's findings up to the persona the kit decided for it:
//   zizmor --offline --config zizmor.yml --persona=auditor --no-ignores --strict-collection \
//     --no-exit-codes --format=json .github | node scripts/check-workflows.ts --zizmor
// --no-exit-codes leaves the verdict to this script, also in a shell with pipefail set.
// It drops zizmor's self-repository for a job that calls ./.github/workflows/<file>: GitHub takes that
// one from the caller's commit, and never from the workspace.
// It keeps zizmor's template-injection above the persona that the kit decided for a secret, which can hold a $ (the
// run's own token can't), and for a matrix whose `include` is an expression, which zizmor takes for a static one.
// It prints each kept finding as `file:line: audit: message` and exits 1 when it keeps any,
// or 2 when stdin is not zizmor's JSON (as when zizmor fails and prints nothing) or holds a persona
// it doesn't know.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import process from "node:process";
import { json } from "node:stream/consumers";

type Occurrence = {
  readonly file: string;
  readonly line: number;
  readonly value: string;
};

/** One `key: value # comment` line of YAML. */
type Entry = {
  readonly isItem: boolean;
  readonly key: string;
  readonly value: string;
  readonly comment: string;
};

type Finding = {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly message: string;
};

// The audits the kit keeps above zizmor's default persona (kits/github-actions/decisions.yaml);
// every other audit keeps only what zizmor shows by default.
/** Any use of a secret, also of `secrets[matrix.name]` and of all in `toJSON(secrets)`. */
const USES_SECRET_RE = /(?<![.\w-])secrets\b(?!(?:\.|\[['"])GITHUB_TOKEN\b)/i;
const PERSONAS = ["regular", "pedantic", "auditor"];
const AUDIT_PERSONAS: Readonly<Record<string, string>> = {
  artipacked: "auditor",
  "concurrency-limits": "pedantic",
  "excessive-permissions": "auditor",
  "ref-version-mismatch": "pedantic",
  "secrets-outside-env": "auditor",
  "unpinned-images": "auditor",
};

const COMMIT_SHA_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;
const KEY_RE = /^(["']?)([\w-]+)\1:(?:\s(.*))?$/;
const VERSION_INPUT_RE = /^[a-z0-9]+[-_]version$/;
/** Their `version` is the release that they make. Of any other action it is the version of a tool. */
const RELEASE_ACTIONS = new Set([
  "getsentry/action-release",
  "google-github-actions/deploy-appengine",
  "release-drafter/release-drafter",
]);

const TIMEOUT_MESSAGE =
  "sets no timeout-minutes, so a hung step holds the runner for 360 minutes: set it a little above the job's longest run";
const UPDATE_BOT_MESSAGE =
  "Dependabot version updates: the kit's pick for update pull requests is Renovate, self-hosted and run by the project's CI. " +
  "Move the settings to renovate.json and remove this file; Dependabot alerts and security updates need no file";

function collectFiles(root: string): string[] {
  const results: string[] = [];
  const workflowsDir = join(root, "workflows");
  if (existsSync(workflowsDir) && statSync(workflowsDir).isDirectory()) {
    for (const entry of readdirSync(workflowsDir).toSorted()) {
      const full = join(workflowsDir, entry);
      if (statSync(full).isFile() && /\.(?:yml|yaml)$/.test(entry)) {
        results.push(full);
      }
    }
  }

  const actionsDir = join(root, "actions");
  if (existsSync(actionsDir) && statSync(actionsDir).isDirectory()) {
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir).toSorted()) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) {
          walk(full);
        } else if (st.isFile() && /^action\.(?:yml|yaml)$/.test(basename(full))) {
          results.push(full);
        }
      }
    };
    walk(actionsDir);
  }

  return results;
}

function isBlankOrComment(raw: string): boolean {
  return /^\s*(?:#|$)/.test(raw);
}

function indentOf(raw: string): number {
  return raw.length - raw.trimStart().length;
}

/** Splits a line such as `  - uses: owner/repo@sha # v1`; undefined when the line sets no key. */
function readEntry(raw: string): Entry | undefined {
  const text = raw.trim();
  const isItem = text.startsWith("- ");
  const match = KEY_RE.exec(isItem ? text.slice(2).trim() : text);
  if (match === null) {
    return undefined;
  }
  const rest = (match[3] ?? "").trim();
  const end = rest.search(/(?:^|\s)#/);
  const value = end < 0 ? rest : rest.slice(0, end).trim();
  return {
    isItem,
    key: match[2] ?? "",
    value: /^(?:"[^"]*"|'[^']*')$/.test(value) ? value.slice(1, -1).trim() : value,
    comment: end < 0 ? "" : rest.slice(rest.indexOf("#", end) + 1).trim(),
  };
}

function record(map: Map<string, Occurrence[]>, key: string, occ: Occurrence): void {
  const list = map.get(key);
  if (list) {
    list.push(occ);
  } else {
    map.set(key, [occ]);
  }
}

function imageRepo(ref: string): string {
  const withoutDigest = ref.split("@")[0] ?? ref;
  const lastSlash = withoutDigest.lastIndexOf("/");
  const lastColon = withoutDigest.lastIndexOf(":");
  if (lastColon > lastSlash) {
    return withoutDigest.slice(0, lastColon);
  }
  return withoutDigest;
}

// recordUses records the commit that one `uses:` line pins; zizmor's unpinned-uses reports one without.
// It returns the remote action, whose inputs may pin a version too.
function recordUses(
  ref: string,
  place: { readonly file: string; readonly line: number },
  pins: Map<string, Occurrence[]>,
): string {
  if (ref.startsWith("./") || ref.startsWith("$/")) {
    return "";
  }
  if (ref.startsWith("docker://")) {
    recordImage(ref.slice("docker://".length), place, pins);
    return "";
  }

  const [target = "", pin = ""] = ref.split("@", 2);
  if (COMMIT_SHA_RE.test(pin)) {
    record(pins, `the commit of ${target.split("/", 2).join("/")}`, { ...place, value: pin.toLowerCase() });
  }
  return target;
}

function recordImage(
  image: string,
  place: { readonly file: string; readonly line: number },
  pins: Map<string, Occurrence[]>,
): void {
  if (!/\s|\$\{\{/.test(image)) {
    record(pins, `the image ${imageRepo(image)}`, { ...place, value: image });
  }
}

/** The remote action that a `uses:` names, or "" for a local one and an image. */
function actionOf(ref: string): string {
  return /^(?:[.$]\/|docker:\/\/)/.test(ref) ? "" : ref.replace(/@[^@]*$/, "");
}

/** The indent of the keys of a step, which an item's first key has only without its dash. */
function keyIndentOf(raw: string, entry: Entry): number {
  return indentOf(raw) + (entry.isItem ? 2 : 0);
}

/** The keys of the step that line `at` is in, whatever their order. The step's keys are at `indent`. */
function stepKeys(lines: readonly string[], at: number, indent: number): readonly Block[] {
  const isInStep = (raw: string): boolean => isBlankOrComment(raw) || indentOf(raw) >= indent;
  let from = at;
  while (from > 0 && isInStep(lines[from]!)) from -= 1;
  let to = at + 1;
  while (to < lines.length && isInStep(lines[to]!)) to += 1;
  // It went up to the step's dash, or past the start of a step whose dash is on a line of its own.
  if (!/^\s*- /.test(lines[from]!)) from += 1;
  while (isBlankOrComment(lines[from]!)) from += 1;
  return keysBelow(lines, from, to);
}

// parsePins records each pin of a file under what it pins, such as "the commit of
// actions/checkout".
function parsePins(lines: readonly string[], file: string, pins: Map<string, Occurrence[]>): void {
  // The action of the step being read, the step's indent, and the indent of its `with:`.
  let action = "";
  let stepIndent = -1;
  let withIndent = -1;
  // The indent of the key whose block scalar is being read. Its text isn't this workflow's YAML.
  let scalarIndent = -1;

  for (const [i, raw] of lines.entries()) {
    if (isBlankOrComment(raw)) {
      continue;
    }
    const indent = indentOf(raw);
    if (scalarIndent >= 0 && indent > scalarIndent) {
      continue;
    }
    scalarIndent = -1;
    if (indent <= withIndent) {
      withIndent = -1;
    }
    if (indent < stepIndent || (indent === stepIndent && raw.startsWith("- ", indent))) {
      action = "";
      withIndent = -1;
    }

    const entry = readEntry(raw);
    if (entry === undefined) {
      continue;
    }
    const { key, value } = entry;
    if (/^[|>][-+\d]*$/.test(value)) {
      scalarIndent = /^\s*(?:-\s+)?/.exec(raw)?.[0].length ?? indent;
    }
    const place = { file, line: i + 1 };
    if (key === "with" && value === "") {
      const at = keyIndentOf(raw, entry);
      // `with:` can come before `uses:`, which records the pin when its own line comes.
      const uses = stepKeys(lines, i, at).find((other) => other.key === "uses");
      if (uses) action = actionOf(uses.value);
      if (action !== "") withIndent = at;
    } else if (value === "") {
      continue;
    } else if (key === "uses") {
      action = recordUses(value, place, pins);
      stepIndent = entry.isItem ? indent : Math.max(0, indent - 2);
      withIndent = -1;
    } else if (
      withIndent >= 0 &&
      (VERSION_INPUT_RE.test(key) || (key === "version" && !RELEASE_ACTIONS.has(action.toLowerCase())))
    ) {
      if (!value.includes("${{")) {
        record(pins, `the ${key} of ${action}`, { ...place, value });
      }
    } else if (key === "image") {
      recordImage(value, place, pins);
    }
  }
}

type Permissions = Map<string, string>;

type Job = {
  name: string;
  line: number;
  permissions?: Permissions;
  called?: string;
  exempt?: boolean;
};

function permissions(lines: readonly string[], index: number, value: string): Permissions {
  if (value === "read-all" || value === "write-all") return new Map([["*", value.split("-")[0]!]]);
  const entries = new Map<string, string>();
  const indent = indentOf(lines[index]!);
  let text = value;
  for (const line of lines.slice(index + 1)) {
    if (isBlankOrComment(line)) continue;
    if (indentOf(line) <= indent) break;
    text += " " + line.trim().replace(/\s+#.*$/, "");
  }
  for (const [, scope, level] of text.matchAll(/([\w-]+)["']?\s*:\s*["']?(read|write|none)\b/g)) {
    if (scope && level) entries.set(scope, level);
  }
  return entries;
}

/** Job permissions replace the entire workflow map, including scopes left out. */
function workflowJobs(lines: readonly string[]): Job[] {
  let defaults: Permissions | undefined;
  let inJobs = false;
  let jobIndent = -1;
  let keyIndent = -1;
  let job: Job | undefined;
  const jobs: Job[] = [];
  for (const [i, raw] of lines.entries()) {
    if (isBlankOrComment(raw)) continue;
    const entry = readEntry(raw);
    const indent = indentOf(raw);
    if (indent === 0) {
      if (entry?.key === "permissions") defaults = permissions(lines, i, entry.value);
      inJobs = entry?.key === "jobs";
      jobIndent = -1;
    } else if (inJobs) {
      if (jobIndent < 0) jobIndent = indent;
      if (indent === jobIndent) {
        job = entry && /^(?:&\S+)?$/.test(entry.value) ? { name: entry.key, line: i + 1 } : undefined;
        if (job) jobs.push(job);
        keyIndent = -1;
      } else if (job && entry) {
        if (keyIndent < 0) keyIndent = indent;
        if (indent !== keyIndent || entry.isItem) continue;
        if (entry.key === "timeout-minutes" || entry.key === "uses") job.exempt = true;
        if (entry.key === "permissions") job.permissions = permissions(lines, i, entry.value);
        if (entry.key === "uses" && /^[.$]\/\.github\/workflows\/[^/]+$/.test(entry.value))
          job.called = basename(entry.value);
      }
    }
  }
  for (const item of jobs) {
    if (defaults) item.permissions ??= defaults;
  }
  return jobs;
}

function checkNames(lines: readonly string[], file: string, findings: Finding[]): void {
  const seen = new Map<string, Set<string>>();
  const code = lines.map((line) => line.replace(/(?:^|\s)#.*$/, "")).join("\n");
  for (const expression of code.matchAll(/\$\{\{[\s\S]*?\}\}|^[ \t]*(?:-[ \t]+)?if:.*$/gm)) {
    // `steps.vars` and `steps.my-vars` are steps.
    for (const match of expression[0].matchAll(/(?<![.\w-])(secrets|vars)(?:\.(\w+)|\[['"](\w+)['"]\])/gi)) {
      const name = (match[2] ?? match[3])!.toUpperCase();
      const contexts = seen.get(name) ?? new Set<string>();
      if (contexts.size === 2) continue;
      contexts.add(match[1]!.toLowerCase());
      seen.set(name, contexts);
      if (contexts.size === 2) {
        findings.push({
          file,
          line: code.slice(0, expression.index + match.index).split("\n").length,
          rule: "secret-variable",
          message: `${name} is read as both a secret and a variable`,
        });
      }
    }
  }
}

type StepInput = { readonly name: string; value: string; line: number };

/** What the `with:` of a step passes. The step's keys are at `indent`. */
function stepInputs(lines: readonly string[], block: Block | undefined, indent: number): readonly StepInput[] {
  const inputs: StepInput[] = [];
  if (block === undefined) return inputs;
  let inputIndent = Number.POSITIVE_INFINITY;
  let eachLine = false;
  for (let j = block.from + 1; j < block.to; j++) {
    const raw = lines[j]!;
    if (isBlankOrComment(raw)) continue;
    const depth = indentOf(raw);
    const last = inputs.at(-1);
    if (depth > inputIndent && last) {
      // Below `|`, each line is a path or a prefix of its own. A key is one value, however many lines it takes.
      if (last.value === "") Object.assign(last, { value: raw.trim(), line: j + 1 });
      else if (eachLine) inputs.push({ name: last.name, value: raw.trim(), line: j + 1 });
      else last.value += ` ${raw.trim()}`;
      continue;
    }
    inputIndent = Number.POSITIVE_INFINITY;
    const input = readEntry(raw);
    if (!input || depth <= indent) continue;
    const isBlock = /^[|>][-+\d]*$/.test(input.value);
    inputIndent = depth;
    eachLine = input.value.startsWith("|") && input.key !== "key";
    inputs.push({ name: input.key, value: isBlock ? "" : input.value, line: j + 1 });
  }
  return inputs;
}

function checkCache(lines: readonly string[], file: string, findings: Finding[], sourceCache?: string): void {
  let scalarIndent = -1;
  for (const [i, line] of lines.entries()) {
    if (isBlankOrComment(line)) continue;
    if (scalarIndent >= 0 && indentOf(line) > scalarIndent) continue;
    const entry = readEntry(line);
    scalarIndent = entry && /^[|>][-+\d]*$/.test(entry.value) ? indentOf(line) + (entry.isItem ? 2 : 0) : -1;
    if (entry?.key !== "uses" || !/^actions\/cache(?:\/(?:restore|save))?@/i.test(entry.value)) continue;
    const indent = keyIndentOf(line, entry);
    const passed = stepKeys(lines, i, indent).find(({ key }) => key === "with");
    const inputs = stepInputs(lines, passed, indent);
    const paths = inputs.filter(({ name }) => name === "path");
    if (sourceCache && paths.length === 1 && paths[0]?.value === sourceCache) continue;
    for (const input of inputs) {
      if (input.name !== "key" && input.name !== "restore-keys") continue;
      if (/\b(?:runner|matrix)\.arch\b|^\$\{\{\s*steps\.[\w-]+\.outputs\.cache-primary-key\s*\}\}$/.test(input.value))
        continue;
      findings.push({
        file,
        line: input.line,
        rule: "cache-key-arch",
        message: `${input.name} must include runner.arch or matrix.arch`,
      });
    }
  }
}

/** One key of a YAML mapping with all that is below it, written in `from` up to `to`. */
type Block = { readonly key: string; readonly value: string; readonly from: number; to: number };

/** The keys right below the line `from`, up to `to`. An item's first key counts like its others. */
function keysBelow(lines: readonly string[], from: number, to: number): readonly Block[] {
  const blocks: Block[] = [];
  let indent = -1;
  for (let i = from; i < to; i += 1) {
    const raw = i === from ? lines[i]!.replace(/^(\s*)- /, "$1  ") : lines[i]!;
    const entry = isBlankOrComment(raw) ? undefined : readEntry(raw);
    if (indent < 0 && entry) indent = indentOf(raw);
    if (entry && indentOf(raw) === indent) blocks.push({ key: entry.key, value: entry.value, from: i, to: i + 1 });
    else if (blocks.length > 0) blocks.at(-1)!.to = i + 1;
  }
  return blocks;
}

function below(lines: readonly string[], block: Block | undefined): readonly Block[] {
  return block === undefined ? [] : keysBelow(lines, block.from + 1, block.to);
}

/** The items of a list such as `steps:`, each as its keys. */
function itemsOf(lines: readonly string[], list: Block | undefined): readonly (readonly Block[])[] {
  if (list === undefined) return [];
  const starts: number[] = [];
  let indent = -1;
  for (let i = list.from + 1; i < list.to; i += 1) {
    const raw = lines[i]!;
    if (!/^\s*-(?:\s|$)/.test(raw)) continue;
    if (indent < 0) indent = indentOf(raw);
    if (indentOf(raw) === indent) starts.push(i);
  }
  return starts.map((start, n) => keysBelow(lines, start, starts[n + 1] ?? list.to));
}

function textOf(lines: readonly string[], block: Block | undefined): string {
  return block === undefined ? "" : lines.slice(block.from, block.to).join("\n");
}

/** Not for a script: the `#` of `"Label issue #$N"` starts none there. */
const withoutComments = (text: string): string => text.replace(/(?:^|\s)#.*$/gm, "");

const byKey = (blocks: readonly Block[], key: string): Block | undefined => blocks.find((block) => block.key === key);

type ReadJob = {
  readonly name: string;
  readonly keys: readonly Block[];
  readonly steps: readonly (readonly Block[])[];
};

function readJobs(lines: readonly string[], top: readonly Block[]): readonly ReadJob[] {
  return below(lines, byKey(top, "jobs")).map((job) => {
    const keys = below(lines, job);
    return { name: job.key, keys, steps: itemsOf(lines, byKey(keys, "steps")) };
  });
}

/** `secrets.KEY != ''` and `'' != secrets.KEY` only ask whether there is one. */
const withoutAsking = (text: string): string =>
  withoutComments(text).replace(
    /\bsecrets(?:\.\w+|\['\w+'\])\s*[!=]=|'[^'\n]*'\s*[!=]=\s*secrets(?:\.\w+|\['\w+'\])/gi,
    "",
  );

/** The names of the secrets whose value a text takes. */
function secretsIn(text: string): readonly string[] {
  return [...withoutAsking(text).matchAll(/\bsecrets(?:\.(\w+)|\[['"](\w+)['"]\])/gi)]
    .map((match) => (match[1] ?? match[2])!)
    .filter((name) => name.toUpperCase() !== "GITHUB_TOKEN");
}

function checkJobSecrets(lines: readonly string[], file: string, findings: Finding[]): void {
  const top = keysBelow(lines, 0, lines.length);
  const jobs = readJobs(lines, top);
  const scopes = [
    { env: byKey(top, "env"), steps: jobs.flatMap(({ steps }) => steps), owner: "the workflow" },
    ...jobs.map(({ name, keys, steps }) => ({ env: byKey(keys, "env"), steps, owner: `job "${name}"` })),
  ];
  for (const { env, steps, owner } of scopes) {
    if (env === undefined || steps.length < 2) continue;
    for (let i = env.from; i < env.to; i += 1) {
      for (const secret of secretsIn(lines[i]!)) {
        findings.push({
          file,
          line: i + 1,
          rule: "job-secret",
          message: `every step of ${owner} gets the secret ${secret}: set it in the env of the step that needs it`,
        });
      }
    }
  }
}

// Anyone can start these, and the run has the repository's own token and secrets.
const PUBLIC_EVENT_RE = /\b(?:issues|issue_comment|discussion|discussion_comment|pull_request_target)\b/;
const EVENT_TEXT_RE =
  /\bgithub\.(?:event\.(?:(?:issue|comment|discussion|pull_request|review)\.(?:title|body)|pull_request\.head\.(?:ref|label))|head_ref)\b/i;
const FOLDER = String.raw`(?:[^\s"'|;&]*/)?`;
const AGENT_CLI = String.raw`["']?${FOLDER}(?:aider|claude(?:-code)?|codex(?:@\S+)?\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*?exec|copilot\s+(?:\S+\s+)*(?:-p|--prompt)|cursor-agent|gemini(?:-cli)?|goose\s+run|llm|opencode\s+run)(?:@\S+)?["']?`;
/** Where a command starts, also behind `sudo` or `KEY=value`. */
const COMMAND = String.raw`(?:^|[;&|(!]|\b(?:then|do|else|if|while)\s)\s*(?:(?:sudo|env|exec|time)\s+(?:-\S+\s+)*|timeout\s+(?:-\S+\s+|[\d.]+[smhd]?\s+)+|\w+=\S*\s+)*`;
const AGENT_RUN_RE = new RegExp(
  `${COMMAND}(?:(?:bunx|npx|pnpm\\s+dlx|pnpx)\\s+(?:-\\S+\\s+)*)?${AGENT_CLI}(?:\\s|$)`,
  "m",
);
const READS_ISSUE_RE = /\bgh\s+(?:issue|pr)\s+view\b/;
const MODEL_KEY_RE =
  /ANTHROPIC|AZURE_AI|CLAUDE|CODEX|COPILOT|CURSOR|GEMINI|GOOGLE_API|LLM|MISTRAL|MODEL|OPENAI|OPENROUTER/i;
/** These ask GitHub whether whoever started the run may write, unless one of the inputs lets everybody in. */
const ASKING_ACTION_RE = /^(?:anthropics\/claude-code-action|openai\/codex-action)@/i;
const LETS_ALL_IN_RE = /^(?:allow-users|allowed_bots|allowed_non_write_users)$/;

/** What stands between `mark`s outside of quotes and parentheses: a and b of `a || b`. */
function splitAt(condition: string, mark: "||" | "&&"): readonly string[] {
  const parts = [""];
  let depth = 0;
  for (const [token] of condition.matchAll(/'[^']*'|\|\||&&|[^'|&]|[|&]/g)) {
    if (token === "(") depth += 1;
    if (token === ")") depth -= 1;
    if (token === mark && depth === 0) parts.push("");
    else parts[parts.length - 1] += token;
  }
  return parts.map((part) => part.trim());
}

const WHO = String.raw`[\w.]*(?:author_association|\.login|github\.(?:triggering_)?actor|event\.label\.name)`;
const OURS = String.raw`(?:'[^']*'|(?:vars|secrets)\.\w+|github\.repository_owner)`;
const ASKS_WHO_RE = new RegExp(
  `^(?:${WHO}\\s*==\\s*${OURS}|${OURS}\\s*==\\s*${WHO}|contains\\(\\s*(?:'[^']*'|vars\\.\\w+|fromJSON\\([^)]*\\))\\s*,(?=.*(?:author_association|\\.login|github\\.(?:triggering_)?actor)).*\\))$`,
  "i",
);

// GitHub calls anyone one of these, or a CONTRIBUTOR after one merged typo.
const ASSOCIATION_RE = /\bauthor_association\b/i;
const STRANGERS_RE = /'[^']*\b(?:CONTRIBUTOR|FIRST_TIMER|FIRST_TIME_CONTRIBUTOR|MANNEQUIN|NONE)\b[^']*'/i;

/** Whether a condition lets in only people it knows: by who wrote the text, or by a label that a person sets. */
function asksWho(condition: string): boolean {
  const ways = splitAt(condition, "||");
  if (ways.length > 1) return ways.every(asksWho);
  const parts = splitAt(condition, "&&");
  if (parts.length > 1) return parts.some(asksWho);
  // One pair around it all: `(a) == (b)` would have come apart above, or is no question of ours.
  return condition.startsWith("(") && condition.endsWith(")")
    ? asksWho(condition.slice(1, -1).trim())
    : ASKS_WHO_RE.test(condition) && !(ASSOCIATION_RE.test(condition) && STRANGERS_RE.test(condition));
}

/** The condition of an `if:`, on one line and without its quotes, its comments and `${{ }}`. */
function conditionOf(lines: readonly string[], block: Block | undefined): string {
  const text = withoutComments(textOf(lines, block))
    .replace(/^\s*(?:-\s+)?["']?if["']?:\s*(?:[|>][-+\d]*\s)?/, "")
    .replace(/\s+/g, " ")
    .trim();
  const plain = /^".*"$/.test(text) ? text.slice(1, -1).replaceAll('\\"', '"') : text;
  return (/^'.*'$/.test(plain) ? plain.slice(1, -1).replaceAll("''", "'") : plain).replace(/\$\{\{|\}\}/g, "").trim();
}

/** Whether a step hands a text that anyone can write to a model: through an action with a prompt, or a CLI. */
function givesText(
  lines: readonly string[],
  step: readonly Block[],
  before: readonly (readonly Block[])[],
  env: string,
): boolean {
  const textIn = (blocks: readonly Block[]): string =>
    blocks.map((block) => (block.key === "if" ? "" : textOf(lines, block))).join("\n");
  const isEventText = (text: string): boolean => EVENT_TEXT_RE.test(text) || READS_ISSUE_RE.test(text);

  const action = byKey(step, "uses")?.value;
  if (action === undefined)
    return AGENT_RUN_RE.test(scriptOf(lines, byKey(step, "run")).text) && isEventText(env + textIn(step));

  const inputs = below(lines, byKey(step, "with"));
  if (ASKING_ACTION_RE.test(action) && !inputs.some(({ key, value }) => LETS_ALL_IN_RE.test(key) && value === "*"))
    return false;
  const prompts = inputs.filter(({ key }) => /^(?:[\w-]+[-_])?prompt(?:[-_]file)?$/.test(key));
  // Without a prompt it reads the issue or the comment that started the run.
  if (prompts.length === 0) return /^anthropics\/claude-code-action@/i.test(action);
  if (isEventText(env + textIn(step))) return true;
  // The step that wrote the prompt's file names it.
  const files = prompts.filter(({ key, value }) => key.endsWith("file") && value !== "").map(({ value }) => value);
  return before.some((other) => {
    const text = textIn(other);
    return isEventText(env + text) && files.some((file) => text.includes(file));
  });
}

function checkAgents(lines: readonly string[], file: string, jobs: readonly Job[], findings: Finding[]): void {
  const top = keysBelow(lines, 0, lines.length);
  if (!PUBLIC_EVENT_RE.test(withoutComments(textOf(lines, byKey(top, "on"))))) return;
  const shared = textOf(lines, byKey(top, "env"));
  for (const { name, keys, steps } of readJobs(lines, top)) {
    const env = shared + textOf(lines, byKey(keys, "env"));
    const agent = steps.find(
      (step, n) =>
        ![keys, step].some((blocks) => asksWho(conditionOf(lines, byKey(blocks, "if")))) &&
        givesText(lines, step, steps.slice(0, n), env),
    );
    if (agent === undefined) continue;
    const granted = [...(jobs.find((job) => job.name === name)?.permissions ?? [])]
      .filter(([, level]) => level === "write")
      .map(([scope]) => (scope === "*" ? "write-all" : `${scope}: write`));
    const secrets = secretsIn(
      env +
        steps
          .flat()
          .map((block) => textOf(lines, block))
          .join("\n"),
    );
    const holds = [...new Set([...granted, ...secrets.filter((secret) => !MODEL_KEY_RE.test(secret))])];
    if (holds.length === 0) continue;
    findings.push({
      file,
      line: agent[0]!.from + 1,
      rule: "agent-event-text",
      message:
        `an agent reads text that anyone can write, in a job with ${holds.join(", ")}: ` +
        "let it answer in a job that only reads, and act on the checked answer in another",
    });
  }
}

/** The text of a value that is written behind its key, without the quotes. */
function valueOf(lines: readonly string[], block: Block): string {
  const text = textOf(lines, block)
    .replace(/^\s*(?:-\s+)?["']?[\w-]+["']?:\s*/, "")
    .replace(/\s*\n\s*/g, " ");
  const quoted = /^"((?:[^"\\]|\\.)*)"/.exec(text);
  if (quoted) return quoted[1]!.replace(/\\(.)/g, (_, char: string) => (char === "n" ? "\n" : char));
  return /^'((?:[^']|'')*)'/.exec(text)?.[1]?.replaceAll("''", "'") ?? text;
}

/** A script with its comments left out and its continued lines joined, and the line that each line of it starts on. */
function scriptOf(
  lines: readonly string[],
  run: Block | undefined,
): { readonly text: string; readonly at: readonly number[] } {
  if (run === undefined) return { text: "", at: [] };
  const isBlock = /^[|>][-+\d]*$/.test(run.value);
  const script = isBlock ? lines.slice(run.from + 1, run.to) : valueOf(lines, run).split("\n");
  const at: number[] = [];
  const joined: string[] = [];
  let goesOn = false;
  for (const [i, raw] of script.entries()) {
    const line = raw.replace(/(?:^|\s)#.*$/, "").trim();
    // A pipe goes on behind a comment or an empty line.
    if (goesOn && line === "") continue;
    if (goesOn) joined[joined.length - 1] += ` ${line.replace(/\\$/, "")}`;
    else {
      joined.push(line.replace(/\\$/, ""));
      at.push(run.from + 1 + (isBlock ? i + 1 : 0));
    }
    goesOn = /(?:\\|\||\|&)$/.test(line) || run.value.startsWith(">");
  }
  return { text: joined.join("\n"), at };
}

const FETCH = String.raw`(?:[\w.~/-]*/)?(?:curl|wget)\s`;
const SHELL = String.raw`(?:(?:sudo|env)\s+(?:-\S+\s+)*|\w+=\S*\s+)*(?:/\S*/)?`;
/** Not the end of `count.sh`. */
const SH = String.raw`(?<![\w.-])(?:ba|da|k|z)?sh`;
const OTHERS = String.raw`(?:node|perl|python[\d.]*|ruby)`;
/** Flags before `-`. Behind -c, -e and -m stands what an interpreter runs instead of its input. */
const FLAGS = String.raw`(?:\s+-(?!\w*[cemnpr]\b|-(?:eval|print)\b)[\w-][\w=-]*)*`;
/** A shell runs its input, unless `-c` says what to run. Other interpreters are named with nothing, or with `-`. */
const INTO_SHELL = String.raw`\|&?\s*${SHELL}(?:${SH}(?=\s|$|[;&|)])(?!\s+-\w*c\b)|${OTHERS}${FLAGS}\s*(?:\s-(?=\s|$)|$|[;&|)]))`;
const RUNS_DOWNLOAD_RE = new RegExp(
  [
    `${COMMAND}${FETCH}(?:[^;&|\\n]|&(?!&)|\\|(?!\\|))*${INTO_SHELL}`,
    String.raw`(?:${SH}|\b${OTHERS})\s+(?:-\S+\s+)*(?:<\(\s*|-\w*[ce]\s+["']?(?:\$\(|${"`"})\s*)${FETCH}`,
    // What `bash` alone and `bash -s stable` read. The input of `bash count.sh` is data.
    String.raw`${SH}\s+(?:-\S+\s+)*(?:-s\s[^;&|<\n]*)?(?:<\s*<\(|<<<\s*["']?\$\()\s*${FETCH}`,
    String.raw`(?:\beval\s+["']?\$\(|(?:\bsource|^\.)\s+<\()\s*${FETCH}`,
  ].join("|"),
);
const DOWNLOAD_RE = new RegExp(String.raw`${COMMAND}${FETCH}(?:[^;&|\n]|&(?!&))*`, "g");
// The letters before `k` take no value: `-ok` writes to a file called k.
const NO_CERTIFICATE_RE =
  /curl\s(?:.*\s)?(?:-[aBfgGiIjJlLMnNOpqRsSvVZ0-9#]*k\S*|--insecure)(?=\s|$)|wget\s(?:.*\s)?--no-check-certificate(?=\s|$)/;
const OWN_MACHINE_RE =
  /^["']?(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]|kubernetes\.default(?:\.svc(?:\.cluster\.local)?)?)(?::[\w${}]+)?(?:[/"'?#]|$)/i;

/** Whether all that a command asks is this machine, or the cluster that it runs in. */
function asksOwnMachine(command: string): boolean {
  const words = command.split(/\s+/);
  const asked = words.filter(
    (word, i) => (/^["']?https?:\/\//i.test(word) || OWN_MACHINE_RE.test(word)) && !words[i - 1]?.endsWith(":"),
  );
  return asked.length > 0 && asked.every((word) => OWN_MACHINE_RE.test(word));
}

function checkScripts(lines: readonly string[], file: string, findings: Finding[]): void {
  const top = keysBelow(lines, 0, lines.length);
  const composite = itemsOf(lines, byKey(below(lines, byKey(top, "runs")), "steps"));
  for (const step of [...readJobs(lines, top).flatMap(({ steps }) => steps), ...composite]) {
    const script = scriptOf(lines, byKey(step, "run"));
    for (const [i, line] of script.text.split("\n").entries()) {
      const place = { file, line: script.at[i] ?? 0, rule: "unchecked-download" };
      if (RUNS_DOWNLOAD_RE.test(line))
        findings.push({
          ...place,
          message:
            "runs what it downloads, and nothing says what that was: save one release, compare its checksum, then run it",
        });
      if (
        [...line.matchAll(DOWNLOAD_RE)].some(([command]) => NO_CERTIFICATE_RE.test(command) && !asksOwnMachine(command))
      )
        findings.push({
          ...place,
          message: "downloads without checking the certificate, so anyone on the way can answer",
        });
    }
  }
}

/** `aws-vault exec prod --` and `op run --` run the command behind them. */
const WRAPPER = String.raw`(?:[\w./-]+\s[^;&|\n]*?\b(?:exec|run)\s(?:[^;&|\n]*?\s)?--\s+)?`;
// What holds a lock on its state, or leaves its release pending, until it is done.
const DEPLOY = [
  String.raw`(?:terraform|tofu)\s+(?:-\S+\s+)*(?:apply|destroy)`,
  String.raw`terragrunt\s(?:[^;&|\n]*\s)?(?:apply|destroy)(?:-all)?`,
  String.raw`helm\s(?:-\S+\s+(?:[^-\s]\S*\s+)?)*?(?:secrets\s+)?(?:upgrade|install|rollback)`,
  String.raw`helmfile\s(?:-\S+\s+(?:[^-\s]\S*\s+)?)*?(?:apply|sync|destroy)`,
  String.raw`pulumi\s(?:-\S+\s+(?:[^-\s]\S*\s+)?)*?(?:up(?:date)?|destroy)`,
].join("|");
const CHANGES_NOTHING_RE = /\s(?:--dry-run(?:=(?:client|server|true))?|--?help|-h)(?=\s|$)/;

const CANCEL_RE = /\bcancel-in-progress["']?:\s*["']?(?:(true)\b|\$\{\{([\s\S]*?)\}\})/;
/** What holds for the run of a push to `main`, of a tag or of a button, and so for a deploy. */
const ON_DEPLOY_RE =
  /^(?:true|github\.ref(?:_name)?\s*==\s*'[^']*'|startsWith\(\s*github\.ref(?:_name)?\s*,\s*'(?!refs\/pull)[^']*'\s*\)|github\.event_name\s*(?:==\s*'(?!pull_request|merge_group)\w+'|!=\s*'(?:pull_request(?:_target)?|merge_group)'))$/i;
/** Each run has a group of its own then, and cancels none. */
const OWN_GROUP_RE = /\bgithub\.(?:run_id|run_number|sha)\b|\bhead[._]sha\b/;
/** Each tag has a group of its own too, when one thing starts the workflow. To publish a new tag starts `push` and every type of `release`. */
const TAG_GROUP_RE = /\bgithub\.(?:ref|ref_name|event\.release\.tag_name)\b/;
const ONLY_TAGS_RE = /^on:(?:push:tags(?:-ignore)?:[^:]*|release:types:-?\w+)$/;

const LOCAL_CLUSTER = "(?:kind|k3[ds]|localstack|microk8s|minikube)";
/** `helm/kind-action` and `medyagh/setup-minikube`, and not `acme/mankind-notify`. */
const OWN_CLUSTER_ACTION_RE = new RegExp(
  String.raw`^["']?[\w.-]+/(?=[^@]*(?:action|cluster|setup))(?:[\w.]+-)*${LOCAL_CLUSTER}(?:-[\w.]+)*(?:/[^@]*)?@`,
  "i",
);
const OWN_CLUSTER_SERVICE_RE = /\bimage:\s*["']?(?:[\w.-]+\/)*(?:localstack\/localstack|rancher\/k3s)/;
const OWN_CLUSTER = [
  String.raw`${FOLDER}kind\s+(?:-\S+\s+)*create\s+cluster`,
  String.raw`${FOLDER}k3d\s+cluster\s+(?:create|start)`,
  String.raw`${FOLDER}minikube\s+(?:-\S+\s+)*start`,
  String.raw`ctlptl\s+(?:apply|create)`,
  String.raw`localstack\s+start`,
  String.raw`(?:snap\s+install\s+)?microk8s\b`,
  String.raw`(?:docker|podman)\s[^;&|\n]*\blocalstack/localstack`,
  String.raw`curl\s[^;&|\n]*\bget\.k3s\.io`,
].join("|");
/** What turns to a cluster that stays. That of a shell variable is not known. */
const OTHER_CLUSTER = [
  String.raw`(?:aws|az|doctl|gcloud)\s[^;&|\n]*\b(?:update-kubeconfig|get-credentials|kubeconfig\s+save)`,
  String.raw`kubectl\s+config\s+use-context\s+(?!["']?(?:${LOCAL_CLUSTER}|\$(?!\{\{)))`,
  String.raw`${FOLDER}(?:kind|k3d|minikube)\s+(?:cluster\s+)?(?:delete|stop)`,
].join("|");
const OTHER_CLUSTER_ACTION_RE = /^["']?(?:azure\/(?:aks|k8s)-set-context|google-github-actions\/get-gke-credentials)@/i;
const OTHER_CLUSTER_FLAG_RE = new RegExp(
  String.raw`(?:--kube-?config|--kube-context|\bKUBECONFIG)(?:=|\s+)["']?(?!\$(?!\{\{)|[^\s"']*(?<![a-z])${LOCAL_CLUSTER})\S`,
);
const CLUSTER_SECRET_RE = /\bsecrets\.\w*KUBE|\bKUBE\w*["']?\s*[:=].*\bsecrets\b/i;
const CLOUD_LOGIN_RE = /^["']?(?:aws-actions\/configure-aws-credentials|azure\/login|google-github-actions\/auth)@/i;
const DEPLOYS_RE = new RegExp(
  `${COMMAND}(?:(?<own>${OWN_CLUSTER})|(?<other>${OTHER_CLUSTER})|${WRAPPER}(?<deploy>${DEPLOY})(?=\\s|$)[^;&|\\n]*)`,
  "gm",
);

/** What a pull request starts is mostly a test of the module itself. */
const ON_PULL = String.raw`github\.event_name\s*(?:==\s*'pull_request(?:_target)?'|!=\s*'push')`;
const ON_PULL_RE = new RegExp(String.raw`\b${ON_PULL}`, "g");
// For a push these fields are null. That equals '' and false, and differs from every name.
const PULL_FIELD = String.raw`github\.(?:base_ref|head_ref|event\.pull_request)\b`;
const ONLY_ON_PULL_RE = new RegExp(
  String.raw`^(?:${ON_PULL}|[^!]*\b${PULL_FIELD}(?:(?!''|\b(?:false|null)\b)[^!])*|${PULL_FIELD}[\w.]*\s*!=\s*(?:''|null))$`,
);

/** Whether a condition is never true for a push. */
function isOnlyOnPull(condition: string): boolean {
  return splitAt(condition, "||").every((one) =>
    splitAt(one, "&&").some((part) => {
      const inner = /^\((.+)\)$/.exec(part)?.[1];
      return inner === undefined ? ONLY_ON_PULL_RE.test(part) : isOnlyOnPull(inner);
    }),
  );
}

/** Whether the run of a push, which deploys, cancels the one before it. */
function cancelsDeploys(concurrency: string): boolean {
  const [, always, condition = ""] = CANCEL_RE.exec(concurrency) ?? [];
  return splitAt(always ?? condition, "||").some((one) => splitAt(one, "&&").every((part) => ON_DEPLOY_RE.test(part)));
}

/** A script without the text that it writes to a file or prints. What a shell reads stays, and so does each line's number. */
function withoutHeredocs(script: string): string {
  const lines = script.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const mark = /(?<!<)<<-?\s*(["']?)([A-Za-z_]\w*)\1/.exec(lines[i]!)?.[2];
    const end = mark === undefined ? -1 : lines.indexOf(mark, i + 1);
    if (end < 0) continue;
    if (!/(?<![\w.-])(?:ba|da|k|s|z)?sh(?=\s|$)/.test(lines[i]!)) lines.fill("", i + 1, end);
    i = end;
  }
  return lines.join("\n");
}

/**
 * The first command of a job that the next run must not cancel. A cluster or a cloud that the job makes itself is gone
 * with the job, until a step turns to another one. A login to a cloud says where `terraform` goes, and not where `helm` does.
 */
function deployOf(
  lines: readonly string[],
  services: string,
  steps: readonly (readonly Block[])[],
  isTest: (step: readonly Block[]) => boolean,
): { readonly command: string; readonly line: number } | undefined {
  let isOwnCluster = OWN_CLUSTER_SERVICE_RE.test(services);
  let hasCloud = false;
  for (const step of steps) {
    const uses = byKey(step, "uses")?.value ?? "";
    if (OWN_CLUSTER_ACTION_RE.test(uses)) isOwnCluster = true;
    if (
      OTHER_CLUSTER_ACTION_RE.test(uses) ||
      step.some((block) => CLUSTER_SECRET_RE.test(withoutComments(textOf(lines, block))))
    )
      isOwnCluster = false;
    hasCloud ||= CLOUD_LOGIN_RE.test(uses);

    const script = scriptOf(lines, byKey(step, "run"));
    for (const { 0: text, index, groups = {} } of withoutHeredocs(script.text).matchAll(DEPLOYS_RE)) {
      const command = groups["deploy"];
      if (command === undefined) {
        isOwnCluster = groups["own"] !== undefined;
        continue;
      }
      const isElsewhere = /^helm/.test(command) ? OTHER_CLUSTER_FLAG_RE.test(text) : hasCloud;
      if (CHANGES_NOTHING_RE.test(text) || (isOwnCluster && !isElsewhere) || isTest(step)) continue;
      const before = script.text.slice(0, index + text.length);
      return { command, line: script.at[before.split("\n").length - 1] ?? 0 };
    }
  }
  return undefined;
}

function checkDeploys(lines: readonly string[], file: string, findings: Finding[]): void {
  const top = keysBelow(lines, 0, lines.length);
  const on = withoutComments(textOf(lines, byKey(top, "on")));
  const isOnPull = /\b(?:pull_request(?:_target)?|merge_group)\b/.test(on);
  const isOnPush = /\bpush\b/.test(on);
  const ownGroup = ONLY_TAGS_RE.test(on.replace(/["'\s{}[\]]/g, "")) ? [OWN_GROUP_RE, TAG_GROUP_RE] : [OWN_GROUP_RE];
  for (const { keys, steps } of readJobs(lines, top)) {
    const groups = [top, keys].map((blocks) => withoutComments(textOf(lines, byKey(blocks, "concurrency"))));
    if (!groups.some((group) => cancelsDeploys(group) && !ownGroup.some((own) => own.test(group)))) continue;
    const isTest = (step: readonly Block[]): boolean => {
      const conditions = [keys, step].map((blocks) => conditionOf(lines, byKey(blocks, "if")));
      return (
        isOnPull &&
        (!isOnPush || conditions.some(isOnlyOnPull)) &&
        !byKey(keys, "environment") &&
        !/\bgithub\.(?:ref|event_name)|\bmerged\b/.test(conditions.join(" ").replace(ON_PULL_RE, ""))
      );
    };
    const found = deployOf(lines, withoutComments(textOf(lines, byKey(keys, "services"))), steps, isTest);
    if (found === undefined) continue;
    const { command, line } = found;
    findings.push({
      file,
      line,
      rule: "cancelled-deploy",
      message:
        `\`${command.split(/\s/, 1)[0]!} ${/\S+$/.exec(command)![0]}\` can be cancelled by the next run halfway, which leaves ` +
        `${command.startsWith("helm") ? "the release pending" : "the state locked"}, and every later deploy fails: ` +
        "set cancel-in-progress: false here, so that the next run waits" +
        (isOnPull && isOnPush
          ? `, or \${{ github.event_name == 'pull_request' }}, which still cancels the old runs of a pull request`
          : ""),
    });
  }
}

/** Local calls are resolved only against files already collected, never paths read from YAML. */
export function workflowContracts(
  sources: ReadonlyMap<string, string>,
  sourceCache?: string,
  checkTimeouts = false,
): Finding[] {
  const findings: Finding[] = [];
  const workflows = new Map<string, Job[]>();
  for (const [file, text] of sources) {
    const lines = text.split(/\r?\n/);
    checkNames(lines, file, findings);
    checkCache(lines, file, findings, sourceCache);
    checkScripts(lines, file, findings);
    checkJobSecrets(lines, file, findings);
    checkDeploys(lines, file, findings);
    const jobs = workflowJobs(lines);
    checkAgents(lines, file, jobs, findings);
    workflows.set(file, jobs);
  }
  const byName = new Map([...workflows].map(([file, jobs]) => [basename(file), jobs]));
  const levels = ["none", "read", "write"];
  for (const [file, jobs] of workflows) {
    for (const job of jobs) {
      if (checkTimeouts && !job.exempt)
        findings.push({
          file,
          line: job.line,
          rule: "timeout-minutes",
          message: `job "${job.name}" ${TIMEOUT_MESSAGE}`,
        });
      // Without permissions in the job or the workflow, the repository's settings decide, and no file says what they are.
      if (!job.called || !job.permissions) continue;
      for (const inner of byName.get(job.called) ?? []) {
        for (const [scope, level] of inner.permissions ?? []) {
          const granted = job.permissions.get(scope) ?? job.permissions.get("*") ?? "none";
          if (levels.indexOf(level) <= levels.indexOf(granted)) continue;
          findings.push({
            file,
            line: job.line,
            rule: "caller-permissions",
            message: `job ${job.name} must grant ${scope}: ${level} for ${job.called} job ${inner.name}`,
          });
        }
      }
    }
  }
  return findings;
}

function checkParity(pins: Map<string, Occurrence[]>, findings: Finding[]): void {
  for (const [subject, list] of pins) {
    const first = new Map<string, Occurrence>();
    for (const o of list) {
      if (!first.has(o.value)) {
        first.set(o.value, o);
      }
    }
    if (first.size <= 1) {
      continue;
    }
    for (const o of list) {
      const others = [...first.values()]
        .filter((other) => other.value !== o.value)
        .map((other) => `${other.value} at ${other.file}:${other.line}`)
        .join(", ");
      findings.push({
        file: o.file,
        line: o.line,
        rule: "pin-parity",
        message: `${subject} is ${o.value} here, and ${others}: use one everywhere`,
      });
    }
  }
}

/** The value at a path of keys in parsed JSON, or undefined where the path leaves it. */
function at(value: unknown, ...keys: readonly string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    current = Reflect.get(current, key);
  }
  return current;
}

function personaRank(persona: unknown): number {
  return PERSONAS.indexOf(typeof persona === "string" ? persona.toLowerCase() : "");
}

/** Whether a Dependabot file opens no version update: each entry only says how the security updates look. */
function isSecurityOnly(lines: readonly string[]): boolean {
  const updates = itemsOf(
    lines,
    keysBelow(lines, 0, lines.length).find(({ key }) => key === "updates"),
  );
  return (
    updates.length > 0 &&
    updates.every((keys) => keys.some(({ key, value }) => key === "open-pull-requests-limit" && value === "0"))
  );
}

/**
 * Whether a value that zizmor takes for a harmless one can hold shell code all the same: a secret with a `$` in it, or
 * one of a matrix whose `include` is an expression, which zizmor takes for a static matrix.
 */
function canRunAsCode(primary: unknown): boolean {
  const fragment = at(primary, "symbolic", "feature_kind", "Subfeature", "fragment");
  // zizmor writes an expression with spaces as a regular expression.
  const text = at(fragment, "Raw") ?? at(fragment, "Regex");
  const value = typeof text === "string" ? text.replaceAll(String.raw`\s+`, " ").replace(/\\(.)/g, "$1") : "";
  const file = at(primary, "symbolic", "key", "Local", "verbatim_path");
  return (
    USES_SECRET_RE.test(withoutAsking(value)) ||
    (/\bmatrix\b/i.test(value) &&
      typeof file === "string" &&
      /\binclude["']?:\s*["']?\$\{\{/.test(readFileSync(file, "utf8")))
  );
}

async function filterZizmor(): Promise<void> {
  let parsed: unknown;
  try {
    parsed = await json(process.stdin);
  } catch {
    // Not JSON: the check below reports it.
  }
  if (!Array.isArray(parsed)) {
    console.error("error: --zizmor reads the JSON that zizmor --format=json prints on stdin");
    process.exit(2);
  }

  const items: unknown[] = parsed;
  const findings: Finding[] = [];
  for (const item of items) {
    const ident = at(item, "ident");
    const audit = typeof ident === "string" ? ident : "?";
    const persona = at(item, "determinations", "persona");
    const rank = personaRank(persona);
    if (rank < 0) {
      console.error(
        `error: zizmor gives ${audit} the persona ${JSON.stringify(persona)}, which this script doesn't know`,
      );
      process.exit(2);
    }
    const locations = at(item, "locations");
    const list: unknown[] = Array.isArray(locations) ? locations : [];
    const primary = list.find((l) => at(l, "symbolic", "kind") === "Primary") ?? list[0];
    if (
      rank > personaRank(AUDIT_PERSONAS[audit] ?? "regular") &&
      !(audit === "template-injection" && canRunAsCode(primary))
    ) {
      continue;
    }
    const named = at(primary, "concrete", "feature");
    if (
      audit === "self-repository" &&
      typeof named === "string" &&
      /^\.\/\.github\/workflows\/[^/]+\.ya?ml$/.test(named)
    ) {
      continue;
    }
    const file = at(primary, "symbolic", "key", "Local", "verbatim_path");
    const row = at(primary, "concrete", "location", "start_point", "row");
    const desc = at(item, "desc");
    findings.push({
      file: typeof file === "string" ? file : "?",
      line: typeof row === "number" ? row + 1 : 0,
      rule: audit,
      message: typeof desc === "string" ? desc : "",
    });
  }

  report(findings);
  console.log(`ok: ${String(items.length)} zizmor findings read, none at the kit's personas`);
}

function report(findings: Finding[]): void {
  if (findings.length === 0) {
    return;
  }
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
  for (const f of findings) {
    console.error(`${f.file}:${String(f.line)}: ${f.rule}: ${f.message}`);
  }
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.argv[2] === "--zizmor") {
    return filterZizmor();
  }
  const targetDir = process.argv[2] ?? ".github";
  if (!existsSync(targetDir)) {
    console.error(`error: directory not found: ${targetDir}`);
    process.exit(1);
  }

  const sourceCache = process.argv
    .slice(3)
    .find((arg) => arg.startsWith("--source-cache="))
    ?.slice("--source-cache=".length);

  const display = (file: string): string => relative(process.cwd(), file) || file;
  const files = collectFiles(targetDir);
  const pins = new Map<string, Occurrence[]>();
  const findings: Finding[] = [];

  for (const name of ["dependabot.yml", "dependabot.yaml"]) {
    const file = join(targetDir, name);
    if (existsSync(file) && !isSecurityOnly(readFileSync(file, "utf8").split(/\r?\n/))) {
      findings.push({ file: display(file), line: 1, rule: "update-bot", message: UPDATE_BOT_MESSAGE });
    }
  }

  const workflows = new Map<string, string>();
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    parsePins(lines, display(file), pins);
    if (dirname(file) === join(targetDir, "workflows")) {
      workflows.set(display(file), text);
    } else {
      checkCache(lines, display(file), findings, sourceCache);
      checkScripts(lines, display(file), findings);
    }
  }

  if (files.length === 0 && findings.length === 0) {
    console.error(`${targetDir}:1: no-input: no workflow or action files found`);
    process.exit(1);
  }
  findings.push(...workflowContracts(workflows, sourceCache, true));
  checkParity(pins, findings);

  report(findings);
  console.log(`ok: ${String(files.length)} workflow and action files checked`);
}

if (import.meta.main) await main();
