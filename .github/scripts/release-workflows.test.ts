import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { selectSteps, VERIFY_PARTS } from "./verify.ts";

// A merge to main never releases: only a workflow that runs on a pushed tag, and on nothing else, may publish a
// package or a GitHub Release. A new registry (PyPI, crates.io) gets its own tag-triggered workflow.
// The `--push` of a `docker build` can be on a later line of its step.
const PUBLISH =
  /\b(?:npm|pnpm|yarn) publish\b|\bcargo publish\b|\buv publish\b|\btwine upload\b|\bpypa\/gh-action-pypi-publish@|\bdocker push\b|\bdocker\/build-push-action@|\bdocker (?:buildx )?build\b(?:(?!\n *- )[^])*? --push\b|\bgh release (?:create|edit)\b|proxy\.golang\.org/;

/** The keys of the `on:` block at the given indent, in order. */
function triggerKeys(lines: readonly string[], indent: number): string[] {
  const keys: string[] = [];
  for (const line of lines) {
    const depth = line.length - line.trimStart().length;
    const key = /^([a-z_]+):/.exec(line.trimStart())?.[1];
    if (depth === indent && key !== undefined) keys.push(key);
  }
  return keys;
}

/** Why a workflow that publishes may run on something other than a pushed tag, or undefined when it may not. */
function untaggedRelease(text: string): string | undefined {
  if (!PUBLISH.test(text)) return undefined;
  const lines = text.split("\n");
  const start = lines.findIndex((line) => /^on:\s*$/.test(line));
  if (start === -1) return "it publishes, and its `on:` is not a block";
  const end = lines.findIndex((line, i) => i > start && /^\S/.test(line));
  const block = lines.slice(start + 1, end === -1 ? undefined : end);
  const events = triggerKeys(block, 2);
  if (events.join() !== "push") return `it publishes, and runs on ${events.join(", ")}`;
  const filters = triggerKeys(block, 4);
  if (filters.join() !== "tags") return `it publishes, and its push runs on ${filters.join(", ")}`;
  return undefined;
}

const root = resolve(import.meta.dirname, "..", "..");

/** The text of a job of a workflow, and the ids of all its jobs. */
function readJob(file: string, id: string): { readonly text: string; readonly ids: readonly string[] } {
  const jobs = readFileSync(join(root, ".github/workflows", file), "utf8").split(/^jobs:\n/m)[1] ?? "";
  // Whatever starts at this depth is a job, also with a comment after its name.
  const blocks = new Map(jobs.split(/^(?= {2}[^ #])/m).map((text) => [text.slice(2, text.indexOf(":")), text]));
  return { text: blocks.get(id) ?? "", ids: [...blocks.keys()] };
}

describe("release workflows", () => {
  it("releases only from a workflow that runs on a pushed tag alone", () => {
    const found: string[] = [];
    for (const dir of [".github/workflows", "kits/github-actions/templates"]) {
      for (const file of readdirSync(join(root, dir)).filter((name) => name.endsWith(".yml"))) {
        const text = readFileSync(join(root, dir, file), "utf8");
        // The service template stages a commit image for promotion on main. No release or other push belongs there.
        if (dir === "kits/github-actions/templates" && file === "image.yml") {
          expect(text.split("\n").filter((line) => PUBLISH.test(line))).toEqual([
            '          docker push "$image:$GITHUB_SHA"',
          ]);
          expect(text).toContain("  push:\n    branches: [main]\n");
          expect(text).toMatch(/^  publish:\n    name: .+\n    needs: image\n    if: github\.event_name == 'push'\n/m);
        } else {
          const why = untaggedRelease(text);
          if (why !== undefined) found.push(`${dir}/${file}: ${why}`);
        }
      }
    }

    expect(found).toEqual([]);
  });

  it("publishes only on tags that the ruleset keeps for maintainers", () => {
    const ruleset: { readonly conditions: { readonly ref_name: { readonly include: readonly string[] } } } = JSON.parse(
      readFileSync(join(root, ".github/rulesets/release-tags.json"), "utf8"),
    );
    // A `*` of a ruleset stands for anything but a slash.
    const kept = ruleset.conditions.ref_name.include.map(
      (pattern) => new RegExp(`^${pattern.split("*").map(RegExp.escape).join("[^/]*")}$`),
    );
    const tags = readdirSync(join(root, ".github/workflows")).flatMap((file) => {
      const text = readFileSync(join(root, ".github/workflows", file), "utf8");
      const block = PUBLISH.test(text) ? (/^    tags:\n((?: {6}- .+\n)+)/m.exec(text)?.[1] ?? "") : "";
      return [...block.matchAll(/- "(.+)"/g)].map((match) => `refs/tags/${(match[1] ?? "").replaceAll("*", "1")}`);
    });

    expect(tags).toEqual(["refs/tags/v1.1.1", "refs/tags/kits/blood/v1.1.1", "refs/tags/kits/go/1/v1.1.1"]);
    expect(tags.filter((tag) => !kept.some((pattern) => pattern.test(tag)))).toEqual([]);
  });

  // A release runs only on a tag, so what is missing there shows when it is too late.
  it("checks a release with every tool and check that a pull request is checked with", () => {
    // The `if:` too: it says which parts a tool is installed for.
    const steps = (file: string) =>
      readJob(file, "verify")
        .text.split("\n      - ")
        .filter((step) => step.startsWith("name: ") && /^ {8}run:/m.test(step))
        .map((step) => step.trimEnd().replaceAll(/^(?:name:| *#).*\n/gm, ""));
    const kit = steps("kit.yml");

    expect(kit).toHaveLength(6);
    expect(kit.filter((step) => !steps("publish.yml").includes(step))).toEqual([]);
  });

  it.each(["kit.yml", "publish.yml"])("runs every part of the verification in %s", (file) => {
    const { text } = readJob(file, "verify");
    expect(/^ {8}part: \[(.+)\]$/m.exec(text)?.[1]?.split(", ")).toEqual(VERIFY_PARTS);
    expect(text).toMatch(
      /^ {6}- name: .+\n {8}run: node --run verify:full -- "--part=\$PART"\n {8}env:\n {10}PART: \$\{\{ matrix\.part \}\}$/m,
    );
    expect(text).not.toMatch(/continue-on-error|^ {4}if:|^ {8}(?:include|exclude):/m);
  });

  it("publishes only after every part of the verification passed", () => {
    for (const [id, needs] of [
      ["publish", "verify"],
      ["release", "publish"],
    ] as const) {
      const { text } = readJob("publish.yml", id);
      expect(text).toMatch(new RegExp(`^ {4}needs: ${needs}\\b`, "m"));
      // With `if: always()` a job runs also when the one it needs failed.
      expect(text).not.toMatch(/^ {4}if:/m);
    }
  });

  // An earlier, less trusted run may have written what a cache holds. zizmor doesn't report actions/cache/restore here.
  it("restores no cache in a workflow that publishes", () => {
    const publishing = readdirSync(join(root, ".github/workflows"))
      .map((file) => [file, readFileSync(join(root, ".github/workflows", file), "utf8")] as const)
      .filter(([, text]) => PUBLISH.test(text));
    expect(publishing.map(([file]) => file)).toEqual(["publish.yml", "release-blood.yml", "release-go.yml"]);
    expect(publishing.filter(([, text]) => /actions\/cache|^ *cache:/m.test(text)).map(([file]) => file)).toEqual([]);
  });

  // A cache that a pull request wrote would be code that nobody reviewed. actions/cache saves too, after the job.
  it("saves a cache only on a push to main", () => {
    const saves = readdirSync(join(root, ".github/workflows"))
      .flatMap((file) => readFileSync(join(root, ".github/workflows", file), "utf8").split("\n      - "))
      .filter((step) => /uses: actions\/cache(?:\/save)?@/.test(step));
    expect(saves).toHaveLength(3);
    for (const step of saves) {
      expect(step).toMatch(/^ {8}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && [^|]+$/m);
    }
  });

  it.each([
    "uses: pypa/gh-action-pypi-publish@release/v1",
    "uses: docker/build-push-action@v6",
    "run: docker push example/app",
    "run: docker build --push --tag example/app .",
    "run: docker buildx build --tag example/app --push .",
    "run: |\n          docker buildx build \\\n            --tag example/app \\\n            --push .",
    "run: >-\n          docker buildx build\n          --tag example/app --push .",
  ])("restricts %j to tags", (step) => {
    const job = `jobs:\n  release:\n    steps:\n      - ${step}\n`;
    expect(untaggedRelease(`on:\n  push:\n    branches: [main]\n${job}`)).toContain("branches");
    expect(untaggedRelease(`on:\n  push:\n    tags: ["v*"]\n${job}`)).toBeUndefined();
  });

  it("lets a workflow build an image that it doesn't push", () => {
    const steps = "      - run: docker buildx build --load .\n      - run: ./sync --push\n";
    expect(
      untaggedRelease(`on:\n  push:\n    branches: [main]\njobs:\n  image:\n    steps:\n${steps}`),
    ).toBeUndefined();
  });

  it("flags a publish on a push to main, beside a tag, or by hand", () => {
    const job = "jobs:\n  release:\n    steps:\n      - run: cargo publish\n";
    expect(untaggedRelease(`on:\n  push:\n    branches: [main]\n${job}`)).toBe(
      "it publishes, and its push runs on branches",
    );
    expect(untaggedRelease(`on:\n  push:\n    tags: ["v*"]\n    branches: [main]\n${job}`)).toBe(
      "it publishes, and its push runs on tags, branches",
    );
    expect(untaggedRelease(`on:\n  push:\n    tags: ["v*"]\n  workflow_dispatch:\n${job}`)).toBe(
      "it publishes, and runs on push, workflow_dispatch",
    );
    expect(untaggedRelease(`on: push\n${job}`)).toBe("it publishes, and its `on:` is not a block");
    expect(untaggedRelease(`on:\n  push:\n    tags: ["v*"]\n${job}`)).toBeUndefined();
    expect(
      untaggedRelease("on:\n  pull_request:\njobs:\n  test:\n    steps:\n      - run: pnpm test\n"),
    ).toBeUndefined();
  });
});

/** The script of the step with the given name. */
function stepScript(workflow: string, name: string): string {
  const lines = readFileSync(join(root, workflow), "utf8").split("\n");
  const start = lines.indexOf("        run: |", lines.indexOf(`      - name: ${name}`)) + 1;
  const end = lines.findIndex((line, i) => i >= start && !/^(?: {10}|$)/.test(line));
  return lines.slice(start, end).join("\n");
}

describe("the check that the branch rules require", () => {
  it("waits for the only other job, and runs also when that failed", () => {
    const ruleset = readFileSync(join(root, ".github/rulesets/main.json"), "utf8");
    const { text, ids } = readJob("kit.yml", "check");
    const context = /^ {4}name: (.+)$/m.exec(text)?.[1];
    expect([...ruleset.matchAll(/"context": "(.+)"/g)].map((match) => match[1])).toEqual([context]);
    // It reads the result of this one job, so another job's failure would pass.
    expect(ids).toEqual(["verify", "check"]);
    expect(text).toMatch(/^ {4}needs: verify$/m);
    // The job's own condition is the only one: a step that is skipped, or may fail, leaves the job green.
    expect(text.match(/^.*\bif: .+$/gm)).toEqual(["    if: always()"]);
    expect(text).not.toContain("continue-on-error");
    expect(text).toMatch(/^ {10}RESULT: \$\{\{ needs\.verify\.result \}\}$/m);
  });

  it.each([
    ["success", 0],
    ["failure", 1],
    ["cancelled", 1],
    ["skipped", 1],
    ["", 1],
  ])("turns the result '%s' into exit code %i", (result, status) => {
    const script = stepScript(".github/workflows/kit.yml", "Fail unless every part passed");
    expect(script).toContain("$RESULT");
    expect(spawnSync("bash", ["-e", "-c", script], { env: { RESULT: result } }).status).toBe(status);
  });
});

/** Whether one of the globs of a workflow's `paths:` holds the file. */
function matchesPaths(file: string, globs: readonly string[]): boolean {
  return globs.some((glob) => {
    const parts = glob.split(/(\*\*\/|\*\*|\*)/).map((part) => {
      if (part === "**/") return "(?:.*/)?";
      if (part === "**") return ".*";
      return part === "*" ? "[^/]*" : RegExp.escape(part);
    });
    return new RegExp(`^${parts.join("")}$`).test(file);
  });
}

describe("the workflows that leave pull requests out", () => {
  const read = (file: string) => readFileSync(join(root, ".github/workflows", file), "utf8");

  // The online tests are the root module's, so a file that runs those offline runs these too.
  it("runs the online tests for each file that runs the root Go tests", () => {
    const workflow = ".github/workflows/online.yml";
    const block = /^ {2}pull_request:\n {4}paths:\n((?: {6}- .+\n)+) {2}push:\n {4}branches: \[main\]\n\n/m.exec(
      read("online.yml"),
    )?.[1];
    const globs = [...(block ?? "").matchAll(/- "?([^"\n]+)"?$/gm)].map((match) => match[1] ?? "");
    const tracked = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).stdout.trim().split("\n");
    const isRootGo = (file: string) => selectSteps([file], "go-root").length > 0;

    expect(tracked.filter((file) => matchesPaths(file, globs))).toEqual(
      tracked.filter((file) => file === workflow || isRootGo(file)),
    );
  });

  it.each<[string, string, string, string[]]>([
    ["skips unrelated changes", "pull_request", "README.md", []],
    ["runs TypeScript on a rule", "pull_request", "kits/typescript/coding-kit/src/a.ts", ["typescript"]],
    ["runs TypeScript on its reports", "pull_request", "corpus/reports/typescript/a", ["typescript"]],
    ["runs TypeScript on dependency changes", "pull_request", "pnpm-lock.yaml", ["typescript"]],
    ["checks the scores", "pull_request", "corpus/SCORES.md", ["typescript"]],
    ["runs Go on an analyzer", "pull_request", "kits/go/analyzers/go.mod", ["go"]],
    ["runs Go on its reports", "pull_request", "corpus/reports/go/a.tsv", ["go"]],
    ["runs both on repository changes", "pull_request", "corpus/repos.json", ["typescript", "go"]],
    ["runs both on shared code", "pull_request", "corpus/lint.ts", ["typescript", "go"]],
    ["runs both on the workflow", "pull_request", ".github/workflows/corpus.yml", ["typescript", "go"]],
    ["runs both on main", "push", "README.md", ["typescript", "go"]],
    ["runs both by hand", "workflow_dispatch", "README.md", ["typescript", "go"]],
    ["runs both when Git can't say what changed", "pull_request", "", ["typescript", "go"]],
  ])("the corpus %s", (_name, event, changed, kits) => {
    const temp = mkdtempSync(join(tmpdir(), "corpus-"));
    try {
      const env = {
        PATH: process.env["PATH"],
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GITHUB_EVENT_NAME: event,
        GITHUB_OUTPUT: join(temp, ".git", "output"),
      };
      const git = (...args: readonly string[]) => {
        const run = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
          cwd: temp,
          encoding: "utf8",
          env,
        });
        expect(run.status, run.stderr).toBe(0);
      };
      git("init", "-q", "-b", "main");
      git("commit", "-q", "--allow-empty", "-m", "main");
      if (changed !== "") {
        // GitHub checks out the merge of the pull request into main.
        git("switch", "-q", "-c", "side");
        mkdirSync(dirname(join(temp, changed)), { recursive: true });
        writeFileSync(join(temp, changed), "changed\n");
        git("add", ".");
        git("commit", "-q", "-m", "side");
        git("switch", "-q", "main");
        // Main moved on: its own change is not the pull request's.
        mkdirSync(join(temp, "kits/go/analyzers"), { recursive: true });
        writeFileSync(join(temp, "kits/go/analyzers/main.go"), "package main\n");
        git("add", ".");
        git("commit", "-q", "-m", "main moves");
        git("merge", "-q", "--no-ff", "-m", "merge", "side");
      }

      const script = stepScript(".github/workflows/corpus.yml", "Select affected kits");
      const run = spawnSync("bash", ["-eo", "pipefail", "-c", script], { cwd: temp, encoding: "utf8", env });
      expect(run.status, run.stderr).toBe(0);
      const output = readFileSync(join(temp, ".git", "output"), "utf8");
      expect(JSON.parse(output.replace("kits=", ""))).toEqual(kits);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it.each([
    ["success", "success", '["go"]', 0],
    ["success", "skipped", "[]", 0],
    ["failure", "skipped", "[]", 1],
    ["success", "skipped", '["go"]', 1],
    ["success", "failure", '["typescript"]', 1],
    ["success", "cancelled", '["typescript"]', 1],
  ] as const)("checks selection %s and matrix %s for %s", (selection, result, kits, status) => {
    const script = stepScript(".github/workflows/corpus.yml", "Check the selected kits");
    expect(script).toContain("$SELECTION");
    expect(
      spawnSync("bash", ["-e", "-c", script], { env: { SELECTION: selection, RESULT: result, KITS: kits } }).status,
    ).toBe(status);
  });

  it("runs on every pull request and caches only the pinned checkouts per kit", () => {
    expect(read("corpus.yml")).not.toContain("    paths:");
    const { text } = readJob("corpus.yml", "result");
    expect(text).toContain("    needs: [kits, check]");
    expect(text).toContain("    if: always()");
    expect(readJob("corpus.yml", "check").text).toContain(
      "corpus-${{ matrix.kit }}-${{ hashFiles('corpus/repos.json') }}",
    );
  });

  it("hands the corpus job the kits that were chosen, and enough history to choose", () => {
    expect(readJob("corpus.yml", "kits").text).toMatch(/^ {10}fetch-depth: 2$/m);
    expect(readJob("corpus.yml", "kits").text).toContain("      kits: ${{ steps.kits.outputs.kits }}\n");
    const { text } = readJob("corpus.yml", "check");
    expect(text).toMatch(/^ {4}needs: kits$/m);
    expect(text).toContain("        kit: ${{ fromJSON(needs.kits.outputs.kits) }}\n");
  });
});

// Whoever may push a tag can put it on any commit, so each release asks whether main has that commit.
describe.each(["publish.yml", "release-blood.yml", "release-go.yml"])("%s", (file) => {
  const text = () => readFileSync(join(root, ".github/workflows", file), "utf8");

  it("refuses a tagged commit that is not on main, before it runs anything else", () => {
    const [first = ""] = text().split("\n    steps:\n")[1]?.split("\n  release:\n") ?? [];
    const steps = first.split(/^ {6}- /m).slice(1);
    expect(steps.slice(0, 2).map((step) => /^name: (.+)$/m.exec(step)?.[1])).toEqual([
      "Check out repository",
      "Verify tagged commit is on main",
    ]);
    expect(steps[1]).not.toMatch(/^ {8}(?:if|continue-on-error):/m);
    // The next question, whether the tag has notes and the manifest's version, is asked on every run too.
    expect(steps.find((step) => step.includes("release-notes.ts"))).toMatch(
      /^name: .+\n {8}run: node \.github\/scripts\/release-notes\.ts "\$GITHUB_REF_NAME" > \/dev\/null\n$/,
    );

    const temp = mkdtempSync(join(tmpdir(), "release-"));
    try {
      const env = { PATH: process.env["PATH"], GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
      const git = (...args: readonly string[]) => {
        const run = spawnSync("git", args, { cwd: temp, encoding: "utf8", env });
        expect(run.status, run.stderr).toBe(0);
        return run.stdout.trim();
      };
      git("init", "-q", "-b", "main");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.com");
      git("remote", "add", "origin", temp);
      git("commit", "-q", "--allow-empty", "-m", "on main");
      const merged = git("rev-parse", "HEAD");
      git("switch", "-q", "-c", "side");
      git("commit", "-q", "--allow-empty", "-m", "beside main");
      const beside = git("rev-parse", "HEAD");

      const script = join(temp, "step.sh");
      writeFileSync(script, stepScript(`.github/workflows/${file}`, "Verify tagged commit is on main"));
      const check = (sha: string) =>
        spawnSync("bash", ["-eo", "pipefail", script], {
          cwd: temp,
          encoding: "utf8",
          env: { ...env, GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v1.2.3", GITHUB_SHA: sha },
        });
      expect(check(merged).status).toBe(0);
      expect(check(beside).status).toBe(1);
      expect(check(beside).stdout).toContain("is not on origin/main");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("starts with no rights, keeps no token on disk, and writes only after its first job", () => {
    expect(text()).toMatch(/^permissions: \{\}$/m);
    expect(text().match(/persist-credentials: false/g)).toHaveLength(text().match(/actions\/checkout@/g)?.length ?? 0);
    const jobs = (text().split("\njobs:\n")[1] ?? "").split(/^(?= {2}[a-z]+:$)/m);
    const writers = jobs.filter((job) => job.includes("contents: write"));
    expect(writers).toHaveLength(1);
    expect(writers.filter((job) => !/^ {4}needs: \w+$/m.test(job))).toEqual([]);
  });
});

// The release tests the kit without `verify.ts`, which needs every other tool too.
it("release-blood.yml runs the Blood kit's checks as a pull request does", () => {
  const steps = selectSteps(["kits/blood/src/kit.blood"]).filter((step) => step.program === "blood");
  const commands = steps.map((step) =>
    ["blood", ...step.args.map((arg) => (arg.includes(" ") ? `"${arg}"` : arg))].join(" "),
  );

  expect(commands).toHaveLength(4);
  expect(steps.every((step) => step.cwd === "kits/blood")).toBe(true);
  const script = stepScript(".github/workflows/release-blood.yml", "Check, lint and test the kit");
  expect(
    script
      .trim()
      .split("\n")
      .map((line) => line.trim()),
  ).toEqual(["cd kits/blood", ...commands]);
});

// The README's badges find a release by its title, and only the npm package may be the Latest one.
it.each([
  ["release-blood.yml", "kits/blood/v0.4.0", "coding-kit-blood@v0.4.0", false],
  ["release-blood.yml", "kits/blood/v0.5.0-rc.1", "coding-kit-blood@v0.5.0-rc.1", true],
  ["release-go.yml", "kits/go/analyzers/v0.4.0", "coding-kit-go@v0.4.0", false],
  ["release-go.yml", "kits/go/validate/v0.4.0", "coding-kit-validate-go@v0.4.0", false],
  ["release-go.yml", "kits/go/other/v0.1.0", "kits/go/other@v0.1.0", false],
])("%s titles the release of %s as %s", (file, tag, title, isPrerelease) => {
  const temp = mkdtempSync(join(tmpdir(), "release-"));
  try {
    // `gh release view` fails until EXISTS is set, and any other command prints its arguments.
    writeFileSync(join(temp, "gh"), '#!/bin/sh\n[ "$2" = view ] && exit "${EXISTS:-1}"\nprintf "%s\\n" "$@"\n', {
      mode: 0o755,
    });
    const script = join(temp, "step.sh");
    writeFileSync(script, stepScript(`.github/workflows/${file}`, "Create or update GitHub Release"));
    const release = (env: Record<string, string>) => {
      const run = spawnSync("bash", ["-eo", "pipefail", script], {
        encoding: "utf8",
        env: { PATH: `${temp}:${String(process.env["PATH"])}`, RUNNER_TEMP: "/tmp", GITHUB_REF_NAME: tag, ...env },
      });
      expect(run.status, run.stderr).toBe(0);
      return run.stdout.trim().split("\n");
    };
    const args = ["--verify-tag", "--latest=false", "--title", title, "--notes-file", "/tmp/notes.md"];
    const want = [tag, ...args, ...(isPrerelease ? ["--prerelease"] : [])];
    expect(release({})).toEqual(["release", "create", ...want]);
    expect(release({ EXISTS: "0" })).toEqual(["release", "edit", ...want]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

describe.each([".github/workflows/publish.yml", "kits/github-actions/templates/publish-npm.yml"])("%s", (workflow) => {
  it.each<[string, string, Record<string, string>, string | undefined]>([
    ["passes a package without install scripts", "1.2.3", { "docs/x.gyp": "" }, undefined],
    ["refuses a tag of another version", "1.2.4", {}, "does not match"],
    ["refuses a .gyp file, which npm builds on install", "1.2.3", { "binding.gyp": "{}" }, "install scripts"],
  ])("%s", (_name, version, files, refusal) => {
    const temp = mkdtempSync(join(tmpdir(), "release-"));
    try {
      const manifest = JSON.stringify({ name: "coding-kit", version, scripts: { build: "tsc" } });
      for (const [file, content] of Object.entries({ "package.json": manifest, ...files })) {
        const path = join(temp, "package", file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
      }
      // Outside the folder that it packs: GNU tar fails when a file there changes.
      const packed = spawnSync("tar", ["-czf", "a.tgz", "package"], { cwd: temp });
      expect(packed.status).toBe(0);
      renameSync(join(temp, "a.tgz"), join(temp, "package", "a.tgz"));

      const script = join(temp, "step.sh");
      writeFileSync(script, stepScript(workflow, "Inspect tarball manifest as data"));
      const run = spawnSync("bash", ["-eo", "pipefail", script], {
        encoding: "utf8",
        env: {
          PATH: process.env["PATH"],
          RUNNER_TEMP: temp,
          GITHUB_REF_TYPE: "tag",
          GITHUB_REF_NAME: "v1.2.3",
          GITHUB_STEP_SUMMARY: join(temp, "summary.md"),
        },
      });
      expect(run.stderr).toBe("");
      expect(run.status).toBe(refusal === undefined ? 0 : 1);
      expect(run.stdout).toContain(refusal ?? "");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

// npm refuses to make an older version `latest`, but only while the command names no tag (npm's lib/commands/publish.js).
describe.each([".github/workflows/publish.yml", "kits/github-actions/templates/publish-npm.yml"])("%s", (workflow) => {
  it.each([
    ["v1.2.3", []],
    ["v1.2.3+build-5", []],
    ["v1.2.3-rc.1", ["--tag", "next"]],
  ])("leaves the npm tag of a release to npm, and gives a prerelease its own: %s", (tag, npmTag) => {
    const temp = mkdtempSync(join(tmpdir(), "publish-"));
    try {
      writeFileSync(join(temp, "npm"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
      mkdirSync(join(temp, "package"));
      writeFileSync(join(temp, "package", "a.tgz"), "");
      const run = spawnSync("bash", ["-eo", "pipefail", "-c", stepScript(workflow, "Publish with OIDC provenance")], {
        encoding: "utf8",
        env: { PATH: `${temp}:${String(process.env["PATH"])}`, RUNNER_TEMP: temp, GITHUB_REF_NAME: tag },
      });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout.trim().split("\n")).toEqual([
        "publish",
        join(temp, "package", "a.tgz"),
        "--provenance",
        "--access",
        "public",
        ...npmTag,
      ]);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

describe("the template that publishes to npm", () => {
  const template = "kits/github-actions/templates/publish-npm.yml";

  it.each([
    ["the section of the version", "# Changelog\n\n## 1.2.3\n\n- New.\n\n## 1.2.2\n\n- Old.\n", 0, "\n- New.\n\n"],
    ["a version that only starts the same", "## 1.2.30\n\n- Other.\n", 1, ""],
    ["an empty section", "## 1.2.3\n\n## 1.2.2\n\n- Old.\n", 1, "\n"],
  ])("takes the release notes from CHANGELOG.md, before it publishes: %s", (_name, changelog, status, notes) => {
    const temp = mkdtempSync(join(tmpdir(), "notes-"));
    try {
      writeFileSync(join(temp, "CHANGELOG.md"), changelog);
      const run = spawnSync("bash", ["-eo", "pipefail", "-c", stepScript(template, "Read the release notes")], {
        cwd: temp,
        encoding: "utf8",
        env: { PATH: process.env["PATH"], RUNNER_TEMP: temp, GITHUB_REF_NAME: "v1.2.3" },
      });
      expect(run.status, run.stderr).toBe(status);
      expect(readFileSync(join(temp, "pack", "notes.md"), "utf8")).toBe(notes);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  // Built at run time, so that this file holds no token of its own.
  const token = ["ghp", "k9Qz7Lm2Xw4RtB8vN3cY6hJ5dF1sG0pAeUiO"].join("_");

  it.each<[string, Record<string, string>, string | undefined]>([
    ["passes a package with no secret", { "dist/index.js": "export const port = 5432;\n" }, undefined],
    ["passes an example of an env file", { ".env.example": "DATABASE_URL=\n" }, undefined],
    ["refuses a token in a build", { "dist/index.js": `export const token = "${token}";\n` }, "github"],
    ["refuses an env file, whatever it holds", { ".env": "PORT=5432\n" }, ".env"],
    ["refuses an env file in a folder", { "dist/.env.production": "PORT=5432\n" }, ".env.production"],
    // betterleaks reads no node_modules, so a secret in there would pass.
    ["refuses bundled dependencies", { "node_modules/accounts/index.js": `"${token}"\n` }, "node_modules"],
    ["refuses dependencies in a build", { "dist/node_modules/accounts/index.js": `"${token}"\n` }, "node_modules"],
  ])("%s", (_name, files, refusal) => {
    const temp = mkdtempSync(join(tmpdir(), "scan-"));
    try {
      const manifest = JSON.stringify({ name: "orders", version: "1.2.3" });
      for (const [file, content] of Object.entries({ "package.json": manifest, ...files })) {
        const path = join(temp, "package", file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
      }
      mkdirSync(join(temp, "pack"));
      expect(spawnSync("tar", ["-czf", "pack/orders-1.2.3.tgz", "package"], { cwd: temp }).status).toBe(0);
      const script = stepScript(template, "Scan the packed files for secrets (betterleaks)");
      const run = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
        cwd: temp,
        encoding: "utf8",
        env: { PATH: process.env["PATH"], RUNNER_TEMP: temp, GITHUB_WORKSPACE: root },
      });
      const said = run.stdout + run.stderr;
      expect(run.status, said).toBe(refusal === undefined ? 0 : 1);
      expect(said).toContain(refusal ?? "");
      expect(said).not.toContain(token);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("scans the tarball before anyone else can get it", () => {
    const steps = [...readFileSync(join(root, template), "utf8").matchAll(/^ {6}- name: (.+)$/gm)].map(
      ([, name]) => name,
    );
    const at = (name: string): number => steps.indexOf(name);
    const scan = at("Scan the packed files for secrets (betterleaks)");
    expect(scan).toBeGreaterThan(at("Verify package exports (publint & attw) and pack tarball"));
    expect(scan).toBeLessThan(at("Upload packed tarball and release notes"));
  });

  it("writes the GitHub Release only after npm has the version", () => {
    const jobs = readFileSync(join(root, template), "utf8").split(/^(?= {2}[a-z]+:$)/m);
    const release = jobs.find((job) => job.startsWith("  release:"));
    expect(release).toMatch(/^ {4}needs: publish$/m);
    expect(release).not.toMatch(/^ {4}if:/m);
    expect(jobs.filter((job) => job.includes("contents: write"))).toEqual([release]);
  });
});
