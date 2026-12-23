#!/usr/bin/env node
// The GitHub Actions kit's own checks of a repository's workflows.
//
// Copy into your repository (for example scripts/check-workflows.ts) and run
// with Node 26+ (no dependencies required):
//   node scripts/check-workflows.ts [.github]
//
// It reads .github/workflows/*.y*ml, .github/actions/**/action.y*ml and
// .github/dependabot.y*ml, prints each finding as `file:line: rule: message`,
// and exits 1 when it finds any:
//   pin-parity       Every remote `uses: owner/repo[/path]@<ref>` is pinned to a full
//                    commit SHA, and every use of one `owner/repo` has the same SHA and
//                    version comment. Every literal toolchain version input in a step's
//                    `with:` (`go-version`, `node-version`, or `version` on a setup
//                    action) is the same for that action and input, and every literal
//                    container image is the same for that image repository.
//   timeout-minutes  Every job of a workflow sets `timeout-minutes`, except a job that
//                    calls a reusable workflow (`uses:`), where GitHub refuses the key.
//   update-bot       No .github/dependabot.y*ml: the kit's pick for update pull requests
//                    is Renovate.
//
// It reads YAML line by line, so it reads what a workflow writes in block style. A job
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
// It prints each kept finding as `file:line: audit: message` and exits 1 when it keeps any,
// or 2 when stdin is not zizmor's JSON (as when zizmor fails and prints nothing).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import process from "node:process";
import { json } from "node:stream/consumers";

type Occurrence = {
  readonly file: string;
  readonly line: number;
  readonly value: string;
};

type Finding = {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly message: string;
};

// The audits the kit keeps above zizmor's default persona (kits/github-actions/decisions.yaml);
// every other audit keeps only what zizmor shows by default.
const PERSONAS = ["regular", "pedantic", "auditor"];
const AUDIT_PERSONAS: Readonly<Record<string, string>> = {
  artipacked: "auditor",
  "concurrency-limits": "pedantic",
  "excessive-permissions": "auditor",
  "ref-version-mismatch": "pedantic",
  "secrets-outside-env": "auditor",
  "template-injection": "auditor",
  "unpinned-images": "auditor",
};

const COMMIT_SHA_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;
const USES_RE = /^(\s*)(?:-\s+)?uses:\s*["']?([^"'\s#]+)["']?(?:\s+#\s*(.+?))?\s*$/;
const IMAGE_RE = /^\s*(?:-\s+)?image:\s*["']?([^"'\s#]+)["']?\s*(?:#.*)?$/;
const KEY_VAL_RE = /^(\s*)([A-Za-z0-9_-]+):\s*(.*?)\s*$/;
const MAPPING_KEY_RE = /^(\s*)(["']?)([^"'\s:#][^"':#]*?)\2:(?:\s+(.*?))?\s*$/;
const VERSION_INPUT_RE = /^(?:version|[a-z0-9]+[-_]version)$/;

const TIMEOUT_MESSAGE =
  "sets no timeout-minutes, so a hung step holds the runner for 360 minutes: set it a little above the job's longest run";
const UPDATE_BOT_MESSAGE =
  "Dependabot version updates: the kit's pick for update pull requests is Renovate, self-hosted and run by the project's CI. " +
  "Move the settings to renovate.json and remove this file; Dependabot alerts and security updates need no file";

function collectFiles(root: string): string[] {
  const results: string[] = [];
  const workflowsDir = join(root, "workflows");
  if (existsSync(workflowsDir) && statSync(workflowsDir).isDirectory()) {
    for (const entry of readdirSync(workflowsDir).sort()) {
      const full = join(workflowsDir, entry);
      if (statSync(full).isFile() && /\.(?:yml|yaml)$/.test(entry)) {
        results.push(full);
      }
    }
  }

  const actionsDir = join(root, "actions");
  if (existsSync(actionsDir) && statSync(actionsDir).isDirectory()) {
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir).sort()) {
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

function unquote(raw: string): string {
  const trimmed = raw.replace(/\s+#.*$/, "").trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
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

// parsePins records each pin of a file under what it pins, such as "the commit of
// actions/checkout", and reports each remote action that is not pinned to a commit.
function parsePins(
  lines: readonly string[],
  file: string,
  pins: Map<string, Occurrence[]>,
  findings: Finding[],
): void {
  let activeStepIndent = -1;
  let activeAction = "";
  let withIndent = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = i + 1;
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }

    const indent = raw.length - raw.trimStart().length;

    // Reset step/with tracking once indentation leaves the current block.
    if (withIndent >= 0 && indent <= withIndent) {
      withIndent = -1;
    }
    if (activeStepIndent >= 0 && indent < activeStepIndent) {
      activeStepIndent = -1;
      activeAction = "";
    }
    if (activeStepIndent >= 0 && indent === activeStepIndent && trimmed.startsWith("- ")) {
      activeStepIndent = -1;
      activeAction = "";
      withIndent = -1;
    }

    const usesMatch = USES_RE.exec(raw);
    if (usesMatch) {
      const ref = usesMatch[2] ?? "";
      const comment = (usesMatch[3] ?? "").trim();

      if (ref.startsWith("./") || ref.startsWith("$/")) {
        activeAction = "";
        withIndent = -1;
        continue;
      }

      if (ref.startsWith("docker://")) {
        const img = ref.slice("docker://".length);
        if (!img.includes("${{")) {
          record(pins, `the image ${imageRepo(img)}`, { file, line, value: img });
        }
        activeAction = "";
        withIndent = -1;
        continue;
      }

      const at = ref.lastIndexOf("@");
      if (at < 0) {
        findings.push({ file, line, rule: "pin-parity", message: `remote uses "${ref}" has no @<sha> pin` });
        activeAction = "";
        continue;
      }

      const target = ref.slice(0, at);
      const pin = ref.slice(at + 1);
      const parts = target.split("/");
      const repo = parts.length >= 2 ? `${parts[0]}/${parts[1]}` : target;

      if (!COMMIT_SHA_RE.test(pin)) {
        findings.push({
          file,
          line,
          rule: "pin-parity",
          message: `action "${target}" is pinned to "${pin}", not a full commit SHA`,
        });
      }

      record(pins, `the commit of ${repo}`, { file, line, value: pin.toLowerCase() });

      const versionTag = comment.split(/\s+/)[0] ?? "";
      if (versionTag.length > 0) {
        record(pins, `the version comment of ${repo}`, { file, line, value: versionTag });
      }

      // Track the enclosing step indent so a following `with:` block binds to this action.
      activeStepIndent = raw.trimStart().startsWith("- ") ? indent : Math.max(0, indent - 2);
      activeAction = target;
      withIndent = -1;
      continue;
    }

    if (activeAction !== "") {
      const kv = KEY_VAL_RE.exec(raw);
      if (kv) {
        const keyIndent = (kv[1] ?? "").length;
        const key = kv[2] ?? "";
        const val = kv[3] ?? "";

        if (key === "with" && val === "") {
          withIndent = keyIndent;
          continue;
        }

        if (withIndent >= 0 && keyIndent > withIndent && VERSION_INPUT_RE.test(key)) {
          const cleanVal = unquote(val);
          if (cleanVal.length > 0 && !cleanVal.includes("${{")) {
            record(pins, `the ${key} of ${activeAction}`, { file, line, value: cleanVal });
          }
          continue;
        }
      }
    }

    const imageMatch = IMAGE_RE.exec(raw);
    if (imageMatch) {
      const img = imageMatch[1] ?? "";
      if (img.length > 0 && !img.includes("${{")) {
        record(pins, `the image ${imageRepo(img)}`, { file, line, value: img });
      }
    }
  }
}

// checkTimeouts reports each job of a workflow that neither sets timeout-minutes nor
// calls a reusable workflow. Only the keys at a job's own indent count, so a comment,
// a block scalar's text or a deeper mapping never sets one.
function checkTimeouts(lines: readonly string[], file: string, findings: Finding[]): void {
  let inJobs = false;
  let jobIndent = -1;
  let keyIndent = -1;
  let job: { name: string; line: number; exempt: boolean } | undefined;

  const finish = (): void => {
    if (job && !job.exempt) {
      findings.push({ file, line: job.line, rule: "timeout-minutes", message: `job "${job.name}" ${TIMEOUT_MESSAGE}` });
    }
    job = undefined;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }

    const indent = raw.length - raw.trimStart().length;
    const key = MAPPING_KEY_RE.exec(raw);

    if (indent === 0) {
      finish();
      inJobs = key?.[3] === "jobs" && (key[4] ?? "").replace(/^#.*$/, "") === "";
      jobIndent = -1;
      continue;
    }
    if (!inJobs) {
      continue;
    }

    if (jobIndent < 0) {
      jobIndent = indent;
    }

    if (indent === jobIndent) {
      finish();
      const value = (key?.[4] ?? "").replace(/^&\S+/, "").replace(/^\s*#.*$/, "").trim();
      // A job that is an alias or a flow mapping is not read here (see the header).
      if (key && value === "") {
        job = { name: key[3] ?? "", line: i + 1, exempt: false };
      }
      keyIndent = -1;
    } else if (job && indent > jobIndent) {
      if (keyIndent < 0) {
        keyIndent = indent;
      }
      if (indent === keyIndent && (key?.[3] === "timeout-minutes" || key?.[3] === "uses")) {
        job.exempt = true;
      }
    }
  }
  finish();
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

async function filterZizmor(): Promise<void> {
  let parsed: unknown;
  try {
    parsed = await json(process.stdin);
  } catch {
    parsed = undefined;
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
    const rank = personaRank(at(item, "determinations", "persona"));
    if (rank < 0 || rank > personaRank(AUDIT_PERSONAS[audit] ?? "regular")) {
      continue;
    }
    const locations = at(item, "locations");
    const list: unknown[] = Array.isArray(locations) ? locations : [];
    const primary = list.find((l) => at(l, "symbolic", "kind") === "Primary") ?? list[0];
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

  const display = (file: string): string => relative(process.cwd(), file) || file;
  const files = collectFiles(targetDir);
  const pins = new Map<string, Occurrence[]>();
  const findings: Finding[] = [];

  for (const name of ["dependabot.yml", "dependabot.yaml"]) {
    const file = join(targetDir, name);
    if (existsSync(file)) {
      findings.push({ file: display(file), line: 1, rule: "update-bot", message: UPDATE_BOT_MESSAGE });
    }
  }

  for (const file of files) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    parsePins(lines, display(file), pins, findings);
    if (dirname(file) === join(targetDir, "workflows")) {
      checkTimeouts(lines, display(file), findings);
    }
  }

  checkParity(pins, findings);

  report(findings);
  console.log(`ok: ${String(files.length)} workflow and action files checked`);
}

await main();
