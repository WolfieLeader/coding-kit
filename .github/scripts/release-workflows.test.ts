import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { selectSteps, VERIFY_PARTS } from "./verify.ts";

// A merge to main never releases: only a workflow that a maintainer runs by hand, and that runs on nothing else, may
// publish a package or a GitHub Release, and each of its jobs runs only on main. Each registry has its own workflow like
// that.
// The `--push` of a `docker build` can be on a later line of its step.
const PUBLISH =
  /\b(?:npm|pnpm|yarn) publish\b|\bcargo publish\b|\buv publish\b|\btwine upload\b|\bpypa\/gh-action-pypi-publish@|\brust-lang\/crates-io-auth-action@|\bdotnet nuget push\b|\bNuGet\/login@|\bdocker push\b|\bdocker\/build-push-action@|\bdocker (?:buildx )?build\b(?:(?!\n *- )[^])*? --push\b|\bgh release (?:create|edit)\b|proxy\.golang\.org/;

/** What stands at the given indent of the `on:` block, in order: the name of an event, or a line that has no plain one. */
function triggerKeys(lines: readonly string[], indent: number): string[] {
  return lines
    .filter((line) => line.search(/\S/) === indent && line[indent] !== "#")
    .map((line) => /^([a-z_]+):/.exec(line.slice(indent))?.[1] ?? line.trim());
}

const ON_MAIN = "    if: github.ref == 'refs/heads/main'";

/** The text of each job of a workflow, by its id. */
function jobBlocks(text: string): ReadonlyMap<string, string> {
  const jobs = text.split(/^jobs:\n/m)[1] ?? "";
  // Whatever starts at this depth is a job, also with a comment after its name.
  return new Map(
    jobs
      .split(/^(?= {2}[^ #])/m)
      .filter((job) => /^ {2}[^ #]/.test(job))
      .map((job) => [job.slice(2, job.indexOf(":")), job]),
  );
}

/** Why a workflow that publishes may run on something other than a person's word on main, or undefined. */
function unguardedRelease(text: string): string | undefined {
  if (!PUBLISH.test(text)) return undefined;
  const lines = text.split("\n");
  const start = lines.findIndex((line) => /^on:\s*$/.test(line));
  if (start === -1) return "it publishes, and its `on:` is not a block";
  const end = lines.findIndex((line, i) => i > start && /^[^\s#]/.test(line));
  const events = triggerKeys(lines.slice(start + 1, end === -1 ? undefined : end), 2);
  if (events.join() !== "workflow_dispatch") return `it publishes, and runs on ${events.join(", ")}`;
  const jobs = [...jobBlocks(text)];
  if (jobs.length === 0) return "it publishes, and its jobs can't be read";
  const open = jobs.filter(([, job]) => !job.split("\n").includes(ON_MAIN)).map(([id]) => id);
  return open.length === 0 ? undefined : `it publishes, and not only main runs ${open.join(", ")}`;
}

const root = resolve(import.meta.dirname, "..", "..");

/** The text of a job of a workflow, and the ids of all its jobs. */
function readJob(file: string, id: string): { readonly text: string; readonly ids: readonly string[] } {
  const blocks = jobBlocks(readFileSync(join(root, ".github/workflows", file), "utf8"));
  return { text: blocks.get(id) ?? "", ids: [...blocks.keys()] };
}

/** The modules that a person can choose in release-go.yml. */
function goModuleChoices(): readonly string[] {
  const text = readFileSync(join(root, ".github/workflows/release-go.yml"), "utf8");
  return /^ {8}options: \[(.+)\]$/m.exec(text)?.[1]?.split(", ") ?? [];
}

describe("release workflows", () => {
  it("releases only from a workflow that a person runs on main, and nothing else starts", () => {
    const found: string[] = [];
    for (const dir of [".github/workflows", "kits/github-actions/templates"]) {
      for (const file of readdirSync(join(root, dir)).filter((name) => name.endsWith(".yml"))) {
        const text = readFileSync(join(root, dir, file), "utf8");
        // The service template stages a commit image for promotion on main. No release or other push belongs there.
        if (dir === "kits/github-actions/templates" && file === "image.yml") {
          expect(text.split("\n").filter((line) => PUBLISH.test(line))).toEqual([
            '          docker push "$image:$GITHUB_SHA" > "$RUNNER_TEMP/push.log"',
          ]);
          expect(text).toContain("  push:\n    branches: [main]\n");
          expect(text).toMatch(
            /^  publish:\n    name: .+\n    needs: image\n    if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\n/m,
          );
          // Every push-only step in `image` also checks refs/heads/main.
          const imageJob = jobBlocks(text).get("image") ?? "";
          expect(imageJob.match(/^ {8}if: github\.event_name == 'push'.*$/gm)).toEqual([
            "        if: github.event_name == 'push' && github.ref == 'refs/heads/main'",
            "        if: github.event_name == 'push' && github.ref == 'refs/heads/main'",
          ]);
          // Digest must be captured from docker push output, never re-queried by mutable tag (TOCTOU).
          expect(text).not.toContain("imagetools inspect");
        } else {
          const why = unguardedRelease(text);
          if (why !== undefined) found.push(`${dir}/${file}: ${why}`);
        }
      }
    }

    expect(found).toEqual([]);
  });

  it("keeps every release tag as it is, and lets a release create it", () => {
    const ruleset: {
      readonly enforcement: string;
      readonly conditions: { readonly ref_name: { readonly include: readonly string[] } };
      readonly rules: readonly { readonly type: string }[];
    } = JSON.parse(readFileSync(join(root, ".github/rulesets/release-tags.json"), "utf8"));
    // The token of a release job is on no bypass list, so with `creation` here no release could make its tag.
    expect(ruleset.enforcement).toBe("active");
    expect(ruleset.rules.map((rule) => rule.type)).toEqual(["update", "deletion", "non_fast_forward"]);

    // A `*` of a ruleset stands for anything but a slash.
    const kept = ruleset.conditions.ref_name.include.map(
      (pattern) => new RegExp(`^${pattern.split("*").map(RegExp.escape).join("[^/]*")}$`),
    );
    const tags = readdirSync(join(root, ".github/workflows")).flatMap((file) => {
      const text = readFileSync(join(root, ".github/workflows", file), "utf8");
      return [...text.matchAll(/^ {10}tag="(.+)"$/gm)].map((match) => match[1] ?? "");
    });
    expect(tags).toEqual([
      "v$VERSION",
      "kits/blood/v$VERSION",
      "kits/csharp/analyzers/v$VERSION",
      "$MODULE/v$VERSION",
      "kits/kotlin/analyzers/v$VERSION",
      "kits/python/analyzers/v$VERSION",
      "kits/rust/analyzers/v$VERSION",
      "kits/swift/analyzers/v$VERSION",
    ]);
    const refs = tags.flatMap((tag) =>
      goModuleChoices().map((dir) => `refs/tags/${tag.replace("$MODULE", dir).replace("$VERSION", "1.1.1")}`),
    );
    expect(refs.filter((ref) => !kept.some((pattern) => pattern.test(ref)))).toEqual([]);
  });

  it("offers each Go module that has a changelog", () => {
    const go = join(root, "kits/go");
    const modules = readdirSync(go)
      .filter((dir) => ["go.mod", "CHANGELOG.md"].every((file) => existsSync(join(go, dir, file))))
      .map((dir) => `kits/go/${dir}`);
    expect(modules.length).toBeGreaterThan(0);
    expect(goModuleChoices()).toEqual(modules);
  });

  // A release runs only by hand, so what is missing there shows when it is too late.
  it("checks a release with every tool and check that a pull request is checked with", () => {
    // The `if:` too: it says which parts a tool is installed for.
    const steps = (file: string) =>
      readJob(file, "verify")
        .text.split("\n      - ")
        .filter(
          (step) => step.startsWith("name: ") && /^ {8}run:/m.test(step) && !step.includes("Run this part of the "),
        )
        .map((step) => step.trimEnd().replaceAll(/^(?:name:| *#).*\n/gm, ""));
    const kit = steps("kit.yml");

    expect(kit).toHaveLength(10);
    expect(kit.filter((step) => !steps("publish.yml").includes(step))).toEqual([]);
  });

  it("runs every part of the verification in publish.yml unconditionally", () => {
    const { text } = readJob("publish.yml", "verify");
    expect(/^ {8}part: \[(.+)\]$/m.exec(text)?.[1]?.split(", ")).toEqual(VERIFY_PARTS);
    expect(text).toMatch(
      /^ {6}- name: .+\n {8}run: node --run verify:full -- "--part=\$PART"\n {8}env:\n {10}PART: \$\{\{ matrix\.part \}\}$/m,
    );
    expect(text).not.toMatch(/continue-on-error|^ {8}(?:include|exclude):/m);
    expect(text.match(/^ {4}if:.*$/gm) ?? []).toEqual([ON_MAIN]);
  });

  it("selects affected parts for pull requests in kit.yml and runs every part full on push and merge_group", () => {
    const choose = readJob("kit.yml", "choose").text;
    expect(choose).toContain("node .github/scripts/verify.ts --choose-parts");
    expect(choose).toContain("node .github/scripts/verify.ts --full --choose-parts");
    const { text } = readJob("kit.yml", "verify");
    expect(text).toContain("\n    needs: choose\n");
    expect(text).toContain("        part: ${{ fromJSON(needs.choose.outputs.parts) }}\n");
    expect(text).toContain('node --run verify -- "--part=$PART"');
    expect(text).toContain('node --run verify:full -- "--part=$PART"');
    expect(text).not.toMatch(/continue-on-error|^ {8}(?:include|exclude):/m);
    expect(text.match(/^ {4}if:.*$/gm) ?? []).toEqual([]);
  });

  it.each([
    ["publish.yml", "verify # every part of it"],
    ["release-csharp.yml", "verify"],
    ["release-python.yml", "verify"],
    ["release-rust.yml", "verify"],
  ])("%s publishes only after the verification passed, and writes the release only after that", (file, first) => {
    for (const [id, needs] of [
      ["publish", first],
      ["release", "[verify, publish]"],
    ] as const) {
      const { text } = readJob(file, id);
      expect(text).toContain(`\n    needs: ${needs}\n`);
      // With `if: always()` a job runs also when the one it needs failed.
      expect(text.match(/^ {4}if:.*$/gm)).toEqual([ON_MAIN]);
    }
  });

  // Neither has a registry, so the GitHub Release is what publishes them.
  it.each([
    ["release-swift.yml", { build: "verify", release: "[verify, build]" }],
    ["release-kotlin.yml", { release: "verify" }],
  ])("%s writes the release only after every other job passed", (file, needs) => {
    expect(readJob(file, "verify").ids).toEqual(["verify", ...Object.keys(needs)]);
    for (const [id, needed] of Object.entries(needs)) {
      const { text } = readJob(file, id);
      expect(text).toContain(`\n    needs: ${needed}\n`);
      expect(text.match(/^ {4}if:.*$/gm)).toEqual([ON_MAIN]);
    }
  });

  // A check that is skipped, or may fail, leaves its job green. This holds the scan and the inspection too.
  it.each(["release-csharp.yml", "release-kotlin.yml", "release-python.yml", "release-rust.yml", "release-swift.yml"])(
    "%s skips no step, and lets none fail",
    (file) => {
      const text = readFileSync(join(root, ".github/workflows", file), "utf8");
      expect(text.match(/^ {6,}(?:- )?if:.*$/gm)).toEqual(["        if: always() && !cancelled()"]);
      expect(text).not.toContain("continue-on-error");
    },
  );

  // `publish.yml` runs every part, and these only the one of their own package.
  it.each([
    ["release-csharp.yml", "csharp-analyzers"],
    ["release-kotlin.yml", "kotlin-analyzers"],
    ["release-python.yml", "python-analyzers"],
    ["release-rust.yml", "rust-analyzers"],
    ["release-swift.yml", "swift-analyzers"],
  ])("%s runs the part %s of the verification, and leaves no change behind", (file, part) => {
    expect(VERIFY_PARTS).toContain(part);
    const steps = readJob(file, "verify").text.split("\n      - ");
    const run = steps.findIndex((step) => step.includes("verify:full"));
    expect(steps[run]).toBe(
      `name: Run this part of the full offline verification\n        run: node --run verify:full -- --part=${part}`,
    );
    const clean = readJob("publish.yml", "verify")
      .text.split("\n      - ")
      .find((step) => step.startsWith("name: Check for a clean worktree"));
    expect(steps[run + 1]).toBe(clean);
  });

  // The release has to be built with what a pull request was tested with.
  it.each([
    ["release-csharp.yml", "verify", "Install the .NET SDK the C# kit decides for"],
    ["release-csharp.yml", "publish", "Install the .NET SDK the C# kit decides for"],
    ["release-kotlin.yml", "verify", "Install the JDK and the Gradle release the Kotlin kit decides for"],
    ["release-swift.yml", "verify", "Install the Swift release the Swift kit decides for"],
  ])("%s installs in %s the toolchain that kit.yml tests with", (file, job, name) => {
    const install = (workflow: string, id: string) =>
      readJob(workflow, id)
        .text.split("\n      - ")
        .find((step) => step.startsWith(`name: ${name}\n`))
        ?.trimEnd()
        // Each part has a folder of its own in kit.yml, and an `if:`.
        .replaceAll(/^ {8}if: .+\n/gm, "")
        .replaceAll("-analyzers", "");
    expect(install("kit.yml", "verify")).toContain("/scripts/install-");
    expect(install(file, job)).toBe(install("kit.yml", "verify"));
  });

  // GitHub can run a failed job again for 30 days, and the last one needs these files then.
  it.each([
    ["release-csharp.yml", ["coding-kit-csharp-release-notes", "coding-kit-csharp-package"]],
    ["release-kotlin.yml", ["coding-kit-kotlin-release-notes", "coding-kit-kotlin-jar"]],
    [
      "release-swift.yml",
      ["coding-kit-swift-release-notes", "coding-kit-swift-linux-x86_64", "coding-kit-swift-macos-arm64"],
    ],
  ])("%s keeps each file that its release needs", (file, names) => {
    const text = readFileSync(join(root, ".github/workflows", file), "utf8");
    const release = readJob(file, "release").text;
    expect([...release.matchAll(/^ {10}name: (.+)$/gm)].map((match) => match[1])).toEqual(names);
    const uploads = text.split(/^ {6}- /m).filter((step) => step.includes("actions/upload-artifact@"));
    for (const step of uploads) expect(step).toMatch(/^ {10}retention-days: 30\b/m);
    const platforms = [...text.matchAll(/^ {10}- \{ platform: ([\w-]+),/gm)].map((match) => match[1] ?? "");
    const uploaded = uploads.flatMap((step) => {
      const name = /^ {10}name: (.+)$/m.exec(step)?.[1] ?? "";
      return name.includes("matrix.") ? platforms.map((one) => name.replace("${{ matrix.platform }}", one)) : [name];
    });
    expect(uploaded.toSorted()).toEqual(names.toSorted());
  });

  // An earlier, less trusted run may have written what a cache holds. zizmor doesn't report actions/cache/restore here.
  it("restores no cache in a workflow that publishes", () => {
    const publishing = readdirSync(join(root, ".github/workflows"))
      .map((file) => [file, readFileSync(join(root, ".github/workflows", file), "utf8")] as const)
      .filter(([, text]) => PUBLISH.test(text));
    expect(publishing.map(([file]) => file)).toEqual([
      "publish.yml",
      "release-blood.yml",
      "release-csharp.yml",
      "release-go.yml",
      "release-kotlin.yml",
      "release-python.yml",
      "release-rust.yml",
      "release-swift.yml",
    ]);
    expect(publishing.filter(([, text]) => /actions\/cache|^ *cache:/m.test(text)).map(([file]) => file)).toEqual([]);
  });

  // A cache that a pull request wrote would be code that nobody reviewed. actions/cache saves too, after the job.
  it("saves a cache only on a push to main", () => {
    const saves = [".github/workflows", "kits/github-actions/templates"]
      .flatMap((dir) => readdirSync(join(root, dir)).map((file) => join(root, dir, file)))
      .filter((file) => file.endsWith(".yml"))
      .flatMap((file) => readFileSync(file, "utf8").split("\n      - "))
      .filter((step) => /uses: actions\/cache(?:\/save)?@/.test(step));
    expect(saves).toHaveLength(12);
    for (const step of saves) {
      expect(step).toMatch(/^ {8}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && [^|]+$/m);
    }
  });

  it.each([
    "uses: pypa/gh-action-pypi-publish@release/v1",
    "uses: rust-lang/crates-io-auth-action@v1",
    "uses: NuGet/login@v1",
    "run: dotnet nuget push dist/kit.1.2.3.nupkg --source https://api.nuget.org/v3/index.json",
    "uses: docker/build-push-action@v6",
    "run: docker push example/app",
    "run: docker build --push --tag example/app .",
    "run: docker buildx build --tag example/app --push .",
    "run: |\n          docker buildx build \\\n            --tag example/app \\\n            --push .",
    "run: >-\n          docker buildx build\n          --tag example/app --push .",
  ])("restricts %j to a run by hand", (step) => {
    const job = `jobs:\n  release:\n${ON_MAIN}\n    steps:\n      - ${step}\n`;
    expect(unguardedRelease(`on:\n  push:\n    branches: [main]\n${job}`)).toBe("it publishes, and runs on push");
    expect(unguardedRelease(`on:\n  workflow_dispatch:\n${job}`)).toBeUndefined();
  });

  it("lets a workflow build an image that it doesn't push", () => {
    const steps = "      - run: docker buildx build --load .\n      - run: ./sync --push\n";
    expect(
      unguardedRelease(`on:\n  push:\n    branches: [main]\njobs:\n  image:\n    steps:\n${steps}`),
    ).toBeUndefined();
  });

  it.each([
    ["a push to main", "on:\n  push:\n    branches: [main]\n", "runs on push"],
    ["a pushed tag", 'on:\n  push:\n    tags: ["v*"]\n', "runs on push"],
    ["a pull request", "on:\n  pull_request:\n", "runs on pull_request"],
    ["a push beside a run by hand", "on:\n  workflow_dispatch:\n  push:\n", "runs on workflow_dispatch, push"],
    ["a call from another workflow", "on:\n  workflow_dispatch:\n  workflow_call:\n", "workflow_call"],
    ["an `on:` in one line", "on: push\n", "its `on:` is not a block"],
    ["an event in double quotes", 'on:\n  workflow_dispatch:\n  "push":\n', 'runs on workflow_dispatch, "push":'],
    ["an event in single quotes", "on:\n  workflow_dispatch:\n  'push':\n", "runs on workflow_dispatch, 'push':"],
    ["an event with a space after it", "on:\n  workflow_dispatch:\n  push :\n", "runs on workflow_dispatch, push :"],
    ["an event in YAML's long form", "on:\n  workflow_dispatch:\n  ? push\n", "runs on workflow_dispatch, ? push"],
    ["an event after a comment", "on:\n  workflow_dispatch:\n# Too.\n  push:\n", "runs on workflow_dispatch, push"],
  ])("flags a publish on %s", (_name, on, why) => {
    expect(unguardedRelease(`${on}jobs:\n  release:\n${ON_MAIN}\n    steps:\n      - run: cargo publish\n`)).toContain(
      why,
    );
  });

  it.each([
    ["no condition", ""],
    ["a condition that a failed job passes", "    if: always() && github.ref == 'refs/heads/main'\n"],
    ["a condition that another branch passes", "    if: github.ref == 'refs/heads/main' || inputs.force\n"],
    ["the condition on a step", "    steps:\n      - if: github.ref == 'refs/heads/main'\n"],
  ])("flags a job of a release with %s", (_name, condition) => {
    const on = "on:\n  workflow_dispatch:\n";
    const build = `  build: # first\n${ON_MAIN}\n    steps:\n      - run: make\n`;
    expect(unguardedRelease(`${on}jobs:\n${build}  release:\n${condition}    run: cargo publish\n`)).toBe(
      "it publishes, and not only main runs release",
    );
    expect(unguardedRelease(`${on}jobs: # all\n${build}  release:\n    run: cargo publish\n`)).toBe(
      "it publishes, and its jobs can't be read",
    );
  });

  it("reads no event in a comment or in the inputs of a run by hand", () => {
    const on = "on:\n  # push:\n  workflow_dispatch: # by hand\n    inputs:\n      push:\n        type: string\n\n";
    expect(
      unguardedRelease(`${on}jobs:\n  release:\n${ON_MAIN}\n    steps:\n      - run: cargo publish\n`),
    ).toBeUndefined();
  });

  it("leaves a workflow that publishes nothing alone", () => {
    expect(
      unguardedRelease("on:\n  pull_request:\njobs:\n  test:\n    steps:\n      - run: pnpm test\n"),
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
  it("waits for both choose and verify, and runs also when either failed", () => {
    const ruleset = readFileSync(join(root, ".github/rulesets/main.json"), "utf8");
    const { text, ids } = readJob("kit.yml", "check");
    const context = /^ {4}name: (.+)$/m.exec(text)?.[1];
    expect([...ruleset.matchAll(/"context": "(.+)"/g)].map((match) => match[1])).toEqual([context]);
    // It reads the result of every other job, so a failure in choose or verify can never pass.
    expect(ids).toEqual(["choose", "verify", "check"]);
    expect(text).toMatch(/^ {4}needs: \[choose, verify\]$/m);
    // The job's own condition is the only one: a step that is skipped, or may fail, leaves the job green.
    expect(text.match(/^.*\bif: .+$/gm)).toEqual(["    if: always()"]);
    expect(text).not.toContain("continue-on-error");
    expect(text).toMatch(/^ {10}CHOOSE_RESULT: \$\{\{ needs\.choose\.result \}\}$/m);
    expect(text).toMatch(/^ {10}VERIFY_RESULT: \$\{\{ needs\.verify\.result \}\}$/m);
  });

  it.each([
    ["success", "success", 0],
    ["failure", "skipped", 1],
    ["success", "failure", 1],
    ["success", "cancelled", 1],
    ["success", "skipped", 1],
    ["", "success", 1],
    ["success", "", 1],
  ])("turns choose='%s' verify='%s' into exit code %i", (choose, verify, status) => {
    const script = stepScript(".github/workflows/kit.yml", "Fail unless every part passed");
    expect(script).toContain("$CHOOSE_RESULT");
    expect(script).toContain("$VERIFY_RESULT");
    expect(
      spawnSync("bash", ["-e", "-c", script], { env: { CHOOSE_RESULT: choose, VERIFY_RESULT: verify } }).status,
    ).toBe(status);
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

describe("what the workflows keep between runs", () => {
  const stepsOf = (file: string): readonly string[] =>
    readFileSync(join(root, file), "utf8")
      .split(/^ {6}- /m)
      .slice(1);
  const pathsOf = (step: string): string =>
    /^ {10}path: (?:\|\n((?: {12}.+\n)+)|(.+)\n)/m.exec(step)?.slice(1).join("") ?? "";

  it.each([".github/workflows/kit.yml", ".github/workflows/corpus.yml", "kits/github-actions/templates/verify.yml"])(
    "saves in %s only folders that a later run restores",
    (file) => {
      const [restored = [], saved = []] = ["restore", "save"].map((action) =>
        stepsOf(file)
          .filter((step) => step.includes(`actions/cache/${action}@`))
          .map(pathsOf),
      );
      expect(saved.length).toBeGreaterThan(0);
      expect(saved.filter((path) => path === "" || !restored.includes(path))).toStrictEqual([]);
    },
  );

  it("restores each toolchain and package folder that the parts of kit.yml download", () => {
    const paths = stepsOf(".github/workflows/kit.yml")
      .filter((step) => step.includes("actions/cache/restore@"))
      .map(pathsOf)
      .join("\n");
    for (const path of [
      "temp }}/tools",
      "temp }}/blood",
      "temp }}/rust",
      "temp }}/${{ matrix.part }}",
      "pnpm/store",
      ".cache/uv",
      ".cargo",
      ".gradle/caches",
      ".nuget/packages",
      "kits/swift/analyzers/.build",
      "go/pkg/mod",
    ]) {
      expect(paths).toContain(path);
    }
  });

  it("lets a push to main finish, so that it saves", () => {
    for (const file of [".github/workflows/kit.yml", ".github/workflows/corpus.yml"]) {
      expect(readFileSync(join(root, file), "utf8")).toContain(
        "  cancel-in-progress: ${{ github.event_name != 'push' }}\n",
      );
    }
  });
});

describe("what the workflows compare with", () => {
  // In an expression 0 is false, so `matrix.part == 'repo' && 0 || 1` is 1 for every part.
  it("fetches the whole history for repo and pull requests, and one commit for other full push parts", () => {
    const { text } = readJob("kit.yml", "verify");
    expect(text).toContain(
      "          fetch-depth: ${{ matrix.part != 'repo' && github.event_name != 'pull_request' && 1 || 0 }}\n",
    );
    // Each step is in one part alone.
    const names = selectSteps(undefined, "repo").map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(["betterleaks", "diff integrity"]));
  });

  it.each([".github/workflows/kit.yml", "kits/github-actions/templates/verify.yml"])(
    "compares a pull request in %s with its own base, and a push with what was there before it",
    (file) => {
      expect(readFileSync(join(root, file), "utf8")).toContain(
        "VERIFY_BASE: ${{ github.event_name == 'push' && github.event.before || format('origin/{0}', github.base_ref || 'main') }}\n",
      );
    },
  );
});

describe("the workflows that leave pull requests out", () => {
  const read = (file: string) => readFileSync(join(root, ".github/workflows", file), "utf8");

  it("audits every lockfile when it changes", () => {
    const text = read("audit.yml");
    for (const [glob, command] of [
      ["pnpm-lock.yaml", "--lockfile=pnpm-lock.yaml"],
      ["**/uv.lock", "git ls-files '*uv.lock' '*Cargo.lock' '*Package.resolved'"],
      ["**/Cargo.lock", "git ls-files '*uv.lock' '*Cargo.lock' '*Package.resolved'"],
      ["**/Package.resolved", "git ls-files '*uv.lock' '*Cargo.lock' '*Package.resolved'"],
    ] as const) {
      expect(text).toContain(`      - "${glob}"\n`);
      expect(text).toContain(command);
    }
  });

  it("installs the npm packages only for the kit whose linter needs them", () => {
    const step = readJob("corpus.yml", "check")
      .text.split(/^ {6}- /m)
      .find((one) => one.includes("pnpm install"));
    expect(step).toContain("        if: matrix.kit == 'typescript'\n");
  });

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
    ["runs Python on an analyzer", "pull_request", "kits/python/analyzers/src/coding_kit/cli.py", ["python"]],
    ["runs Python on its reports", "pull_request", "corpus/reports/python/a.tsv", ["python"]],
    ["runs Rust on an analyzer", "pull_request", "kits/rust/analyzers/src/cli.rs", ["rust"]],
    ["runs Rust on its installer", "pull_request", "kits/rust/scripts/install-rust.sh", ["rust"]],
    ["runs Rust on its reports", "pull_request", "corpus/reports/rust/a.tsv", ["rust"]],
    ["runs all on repository changes", "pull_request", "corpus/repos.json", ["typescript", "go", "python", "rust"]],
    ["runs all on shared code", "pull_request", "corpus/lint.ts", ["typescript", "go", "python", "rust"]],
    [
      "runs all on the workflow",
      "pull_request",
      ".github/workflows/corpus.yml",
      ["typescript", "go", "python", "rust"],
    ],
    ["runs all on main", "push", "README.md", ["typescript", "go", "python", "rust"]],
    ["runs all by hand", "workflow_dispatch", "README.md", ["typescript", "go", "python", "rust"]],
    ["runs all when Git can't say what changed", "pull_request", "", ["typescript", "go", "python", "rust"]],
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
      const run = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
        cwd: temp,
        encoding: "utf8",
        env,
      });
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
      spawnSync("bash", ["-e", "-c", script], {
        env: { SELECTION: selection, RESULT: result, KITS: kits },
      }).status,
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
  it("runs tools.yml whenever any file checked by kits/repo/tools/check.sh changes", () => {
    const text = read("tools.yml");
    const wantPaths = [
      "kits/repo/tools/**",
      "kits/go/decisions.yaml",
      "kits/python/decisions.yaml",
      "kits/rust/decisions.yaml",
      "kits/sql/squawk.yaml",
      ".node-version",
      "package.json",
      ".github/workflows/tools.yml",
    ];
    for (const trigger of ["pull_request", "push"]) {
      const re =
        trigger === "pull_request"
          ? /^ {2}pull_request:\n {4}paths:\n((?: {6}- .+\n)+)/m
          : /^ {2}push:\n {4}branches: \[main\]\n {4}paths:\n((?: {6}- .+\n)+)/m;
      const block = re.exec(text)?.[1] ?? "";
      const globs = [...block.matchAll(/- "?([^"\n]+)"?$/gm)].map((match) => match[1] ?? "");
      expect(globs, `${trigger} paths`).toEqual(wantPaths);
    }
  });

  it("captures the pushed digest directly from docker push output in image.yml", () => {
    const digest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const runPush = (pushOutput: string) => {
      let result: ReturnType<typeof runStep> | undefined;
      let output = "";
      withTemp((temp) => {
        const docker = `#!/bin/sh
case "$1" in
  load|tag) exit 0 ;;
  # It reads the password as docker does. Gone before that, it breaks the pipe (exit 141).
  login) cat >/dev/null ;;
  push)
    cat <<'EOF'
${pushOutput}
EOF
    exit 0 ;;
  *) echo "unexpected docker subcommand: $*" >&2; exit 9 ;;
esac
`;
        writeFileSync(join(temp, "docker"), docker, { mode: 0o755 });
        result = runStep("kits/github-actions/templates/image.yml", "Push the image", temp, {
          GH_TOKEN: "tok",
          GITHUB_ACTOR: "bot",
          GITHUB_REPOSITORY: "Org/App",
          GITHUB_SHA: "abc123",
        });
        const outFile = join(temp, "output");
        if (existsSync(outFile)) output = readFileSync(outFile, "utf8");
      });
      return { result: result!, output };
    };

    const ok = runPush(`The push refers to repository [ghcr.io/org/app]\nabc123: digest: ${digest} size: 1234`);
    expect(ok.result.status, ok.result.stdout + ok.result.stderr).toBe(0);
    expect(ok.output).toBe(`name=ghcr.io/org/app\ndigest=${digest}\n`);

    const bad = runPush("The push refers to repository [ghcr.io/org/app]\nabc123: digest: not-a-digest size: 1234");
    expect(bad.result.status).toBe(1);
    expect(bad.result.stdout).toContain("digest");
    expect(bad.output).toBe("");
  });
});

const TEMPLATE = "kits/github-actions/templates/publish-npm.yml";
const NPM = ".github/workflows/publish.yml";
const PYTHON = ".github/workflows/release-python.yml";
const RUST = ".github/workflows/release-rust.yml";
const CSHARP = ".github/workflows/release-csharp.yml";
const KOTLIN = ".github/workflows/release-kotlin.yml";
const SWIFT = ".github/workflows/release-swift.yml";
const RELEASES = [
  NPM,
  ".github/workflows/release-blood.yml",
  CSHARP,
  ".github/workflows/release-go.yml",
  KOTLIN,
  PYTHON,
  RUST,
  SWIFT,
  TEMPLATE,
];

/** Runs a step as GitHub does, in a folder of its own that is on the PATH too, so a file there stands in for a tool. */
function runStep(
  workflow: string,
  name: string,
  temp: string,
  env: Readonly<Record<string, string>>,
  cwd = temp,
): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const script = join(temp, "step.sh");
  writeFileSync(script, stepScript(workflow, name));
  return spawnSync("bash", ["-eo", "pipefail", script], {
    cwd,
    encoding: "utf8",
    env: {
      PATH: `${temp}:${String(process.env["PATH"])}`,
      HOME: process.env["HOME"],
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      RUNNER_TEMP: temp,
      GITHUB_OUTPUT: join(temp, "output"),
      ...env,
    },
  });
}

/** Calls `use` with a folder that is gone afterwards. */
function withTemp(use: (temp: string) => void): void {
  const temp = mkdtempSync(join(tmpdir(), "release-"));
  try {
    use(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const RELEASED = "Refuse a version that is already released";
const WRITE = "Create or update GitHub Release";
const MOVED = "Refuse to publish when main has moved on";

/**
 * Stands in for `gh`. A release exists when EXISTS is 0. The tag TAG is at the commit BEFORE, and at AFTER once a
 * release was written; with no commit there, GitHub answers with ANSWER. Writing a release prints the arguments.
 */
const GH = String.raw`#!/bin/sh
case "$1 $2" in
  "release view") exit "$EXISTS" ;;
  "release create" | "release edit")
    touch "$RUNNER_TEMP/written"
    printf '%s\n' "$@"
    exit ;;
  "release upload") printf '%s\n' "$@"; exit ;;
esac
[ "$*" = "api repos/example/app/commits/tags/$TAG --jq .sha" ] || exit 9
[ -e "$RUNNER_TEMP/written" ] && BEFORE=$AFTER
[ -n "$BEFORE" ] || { echo "gh: $ANSWER" >&2; exit 1; }
echo "$BEFORE"
`;
const NO_TAG = "No commit found for SHA: tags/v1.2.3 (HTTP 422)";

describe.each(RELEASES)("%s", (workflow) => {
  const text = () => readFileSync(join(root, workflow), "utf8");
  const firstSteps = () => {
    const [first = ""] = jobBlocks(text()).values();
    return first
      .split(/^ {6}- /m)
      .slice(1)
      .map((step) => ({ step, name: /^name: (.+)$/m.exec(step)?.[1] ?? "" }));
  };

  // The `if:` of a job is not all: a copy of the workflow can lose it.
  it("refuses any ref but main before it runs anything else", () => {
    const [first] = firstSteps();
    expect(first?.name).toBe("Refuse any ref but main");
    expect(first?.step).not.toMatch(/^ {8}(?:if|continue-on-error):/m);
    withTemp((temp) => {
      const status = (ref: string) => runStep(workflow, "Refuse any ref but main", temp, { GITHUB_REF: ref }).status;
      expect(status("refs/heads/main")).toBe(0);
      for (const ref of ["refs/heads/side", "refs/heads/main2", "refs/tags/main", "refs/tags/v1.2.3", "main", ""]) {
        expect(status(ref), ref).toBe(1);
      }
    });
  });

  it("asks on every run whether the version has notes and is new, before it tests or builds", () => {
    const names = firstSteps().map(({ name }) => name);
    const read = names.findIndex((name) => name.startsWith("Read the version"));
    expect(read).toBeGreaterThan(0);
    expect(names[read + 1]).toBe(RELEASED);
    const tests = /^(?:Run this part|Check, lint and test|Test the module|Verify before packing)/;
    expect(names.findIndex((name) => tests.test(name))).toBeGreaterThan(read + 1);
    for (const { step } of firstSteps().slice(read, read + 2)) {
      expect(step).not.toMatch(/^ {8}(?:if|continue-on-error):/m);
    }
  });

  it("refuses a version whose tag exists, and one it can't ask about", () => {
    withTemp((temp) => {
      writeFileSync(join(temp, "npm"), "#!/bin/sh\necho 'npm error code E404' >&2\nexit 1\n", {
        mode: 0o755,
      });
      writeFileSync(join(temp, "curl"), "#!/bin/sh\nprintf 404\n", { mode: 0o755 });
      const git = (...args: readonly string[]) => {
        const run = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
          cwd: temp,
          encoding: "utf8",
          env: {
            PATH: process.env["PATH"],
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_SYSTEM: "/dev/null",
          },
        });
        expect(run.status, run.stderr).toBe(0);
      };
      git("init", "-q", "-b", "main");
      git("commit", "-q", "--allow-empty", "-m", "main");
      const env = { NAME: "coding-kit", MODULE: "kits/go/validate", VERSION: "1.2.3" };
      const noRemote = runStep(workflow, RELEASED, temp, env);
      expect(noRemote.status).not.toBe(0);

      git("remote", "add", "origin", temp);
      for (const tag of ["v1.2.4", "v1.2.3-rc.1", "other/v1.2.3"]) git("tag", tag);
      const free = runStep(workflow, RELEASED, temp, env);
      expect(free.status, free.stdout + free.stderr).toBe(0);

      for (const dir of ["", "kits/blood/", "kits/go/validate/"]) git("tag", `${dir}v1.2.3`);
      for (const kit of ["csharp", "kotlin", "python", "rust", "swift"]) git("tag", `kits/${kit}/analyzers/v1.2.3`);
      const taken = runStep(workflow, RELEASED, temp, env);
      expect(taken.status).toBe(1);
      expect(taken.stdout).toContain("v1.2.3 already exists");
    });
  });

  // GitHub ignores the target of a release whose tag exists, and anyone who can write may push that tag during a run.
  it.each<[string, Record<string, string>, number, string, boolean]>([
    ["passes a tag that the release makes", {}, 0, "", true],
    ["passes a tag that an earlier run made", { BEFORE: "abc123", EXISTS: "0" }, 0, "", true],
    ["passes when GitHub answers 404 for no tag", { ANSWER: "Not Found (HTTP 404)" }, 0, "", true],
    ["refuses a tag that points elsewhere", { BEFORE: "bad456" }, 1, "is at bad456, not at", false],
    ["refuses to edit its release too", { BEFORE: "bad456", EXISTS: "0" }, 1, "is at bad456, not at", false],
    ["refuses when GitHub gives no answer", { ANSWER: "Server Error (HTTP 500)" }, 1, "didn't say", false],
    ["fails when the tag came from elsewhere meanwhile", { AFTER: "bad456" }, 1, "is at bad456, not at", true],
    ["fails when no tag came", { AFTER: "" }, 1, "", true],
  ])("%s", (_name, state, status, refusal, isWritten) => {
    withTemp((temp) => {
      writeFileSync(join(temp, "gh"), GH, { mode: 0o755 });
      const module = "kits/go/validate";
      const tag = /^ {10}tag="(.+)"$/m.exec(text())?.[1]?.replace("$MODULE", module).replace("$VERSION", "1.2.3") ?? "";
      const release = {
        MODULE: module,
        VERSION: "1.2.3",
        GH_REPO: "example/app",
        GITHUB_SHA: "abc123",
      };
      const github = {
        TAG: tag,
        EXISTS: "1",
        BEFORE: "",
        AFTER: "abc123",
        ANSWER: NO_TAG,
        ...state,
      };
      const run = runStep(workflow, WRITE, temp, { ...release, ...github });
      expect(run.status, run.stdout + run.stderr).toBe(status);
      expect(run.stdout).toContain(refusal);
      expect(existsSync(join(temp, "written"))).toBe(isWritten);
    });
  });

  it("starts with no rights, keeps no token on disk, and writes only after its first job", () => {
    expect(text()).toMatch(/^permissions: \{\}$/m);
    expect(text().match(/persist-credentials: false/g)).toHaveLength(text().match(/actions\/checkout@/g)?.length ?? 0);
    // A tag of an action can move to other code, and a commit can't.
    const actions = text().match(/\buses: .+/g) ?? [];
    expect(actions.filter((line) => !/^uses: [\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line))).toEqual([]);
    // `write-all` too, and a right that has no comment.
    const rights = [...jobBlocks(text())].flatMap(([id, job]) =>
      (job.match(/\b[a-z-]+: write\b/g) ?? []).map((right) => `${id} ${right}`),
    );
    expect(rights.filter((right) => right !== "publish id-token: write")).toEqual(["release contents: write"]);
    expect(jobBlocks(text()).get("release")).toMatch(/^ {4}needs: (?:\w+|\[\w+(?:, \w+)*\])$/m);
    // A run that stops halfway can leave a version in the registry with no tag.
    expect(text()).toMatch(/^concurrency:\n {2}group: .+\n {2}cancel-in-progress: false$/m);
    // What a person typed reaches a script as data, never as a part of it.
    const inputs = text().match(/^.*\binputs\..*$/gm) ?? [];
    expect(inputs.filter((line) => !/^ +[A-Za-z_]+: [a-z-]*\$\{\{ inputs\.\w+ \}\}$/.test(line))).toEqual([]);
    // Every pinned Node.js release matches .node-version (never a floating major like "26").
    const wantNode = readFileSync(join(root, ".node-version"), "utf8").trim();
    const nodeVersions = [...text().matchAll(/^ {10}node-version: "?([^"\n]+)"?$/gm)].map((m) => m[1]);
    for (const ver of nodeVersions) {
      expect(ver).toBe(wantNode);
    }
    // The `release` job holds `contents: write`, so it checks out and executes zero repo code.
    const releaseJob = jobBlocks(text()).get("release") ?? "";
    expect(releaseJob).not.toContain("actions/checkout@");
    expect(releaseJob).not.toContain("actions/setup-node@");
    expect(releaseJob).toContain("actions/download-artifact@");
    // GitHub can run a failed job again for 30 days, and this one needs the notes then.
    const notesUploads = text()
      .split(/^ {6}- /m)
      .filter((step) => step.includes("actions/upload-artifact@") && /release-notes|npm-tarball/.test(step));
    expect(notesUploads).toHaveLength(1);
    expect(notesUploads[0]).toMatch(/^ {10}retention-days: 30\b/m);
  });
});

const CSPROJ = "src/CodingKit.Analyzers/CodingKit.Analyzers.csproj";
const CLI_SWIFT = "Sources/CodingKitSwift/CLI.swift";

describe("the version of a release", () => {
  const read = "Read the version, and check that it has changelog notes";
  const newest = (dir: string) =>
    /^## (\d\S*)$/m.exec(readFileSync(join(root, dir, "CHANGELOG.md"), "utf8"))?.[1] ?? "";
  const go = "github.com/WolfieLeader/coding-kit/kits/go";

  it.each([
    ["publish.yml", {}, `version=${newest("kits/typescript/coding-kit")}\n`],
    ["release-csharp.yml", {}, `version=${newest("kits/csharp/analyzers")}\n`],
    ["release-kotlin.yml", {}, `version=${newest("kits/kotlin/analyzers")}\n`],
    ["release-swift.yml", {}, `version=${newest("kits/swift/analyzers")}\n`],
    ["release-blood.yml", {}, `version=${newest("kits/blood")}\n`],
    [
      "release-go.yml",
      { MODULE: "kits/go/analyzers", INPUT_VERSION: newest("kits/go/analyzers") },
      `module=kits/go/analyzers\nversion=${newest("kits/go/analyzers")}\ngo_module=${go}/analyzers\n`,
    ],
    [
      "release-go.yml",
      { MODULE: "kits/go/validate", INPUT_VERSION: "0.4.0" },
      `module=kits/go/validate\nversion=0.4.0\ngo_module=${go}/validate\n`,
    ],
  ])("%s reads it with %j", (file, env, output) => {
    withTemp((temp) => {
      const run = runStep(`.github/workflows/${file}`, read, temp, env, root);
      expect(run.status, run.stderr).toBe(0);
      expect(readFileSync(join(temp, "output"), "utf8")).toBe(output);
    });
  });

  it.each([
    ["kits/go/validate", "9.9.9", 'has no "## 9.9.9" section'],
    ["kits/go/validate", "v0.4.0", "is not a semantic version"],
    ["kits/go/validate", "*", "is not a semantic version"],
    ["kits/go/validate", "0.4.0\nmodule=x", "is not a semantic version"],
    ["kits/typescript/coding-kit", "", "has no go.mod"],
    ["", "0.4.0", "has no go.mod"],
  ])("release-go.yml refuses %j at %j", (module, version, refusal) => {
    withTemp((temp) => {
      const env = { MODULE: module, INPUT_VERSION: version };
      const run = runStep(".github/workflows/release-go.yml", read, temp, env, root);
      expect(run.status).toBe(1);
      expect(run.stdout + run.stderr).toContain(refusal);
      expect(existsSync(join(temp, "output"))).toBe(false);
    });
  });

  // Notes wait under "Unreleased" until a maintainer names the version.
  it.each([
    ["## 0.6.0", 0, "module=kits/go/kit\nversion=0.6.0\ngo_module=example.com/kit\n", ""],
    ["## Unreleased", 1, "", '"Unreleased" is not a semantic version'],
  ])("release-go.yml with no version takes the first section, %s", (section, status, output, refusal) => {
    withTemp((temp) => {
      const dir = "kits/go/kit";
      mkdirSync(join(temp, dir), { recursive: true });
      mkdirSync(join(temp, ".github/scripts"), { recursive: true });
      copyFileSync(join(root, ".github/scripts/release-notes.ts"), join(temp, ".github/scripts/release-notes.ts"));
      writeFileSync(join(temp, dir, "go.mod"), "module example.com/kit\n");
      writeFileSync(join(temp, dir, "CHANGELOG.md"), `# Changelog\n\n${section}\n\n- New.\n\n## 0.5.0\n\n- Old.\n`);
      const run = runStep(".github/workflows/release-go.yml", read, temp, { MODULE: dir, INPUT_VERSION: "" });
      expect(run.status, run.stderr).toBe(status);
      expect(run.stdout + run.stderr).toContain(refusal);
      expect(existsSync(join(temp, "output")) ? readFileSync(join(temp, "output"), "utf8") : "").toBe(output);
    });
  });

  // https://go.dev/ref/mod#major-version-suffixes, and Go takes the build metadata off a version it is asked for.
  it.each([
    ["example.com/kit", "1.2.3", undefined],
    ["example.com/kit", "0.1.0-rc.1", undefined],
    ["example.com/kit/v2", "2.0.0", undefined],
    ["example.com/kit/v12", "12.1.0-rc.1", undefined],
    ["example.com/kit", "0.4.0+a-b", "build metadata"],
    ["example.com/kit/v2", "2.0.0-rc.1+b", "build metadata"],
    ["example.com/kit", "2.0.0", "has to end in /v2"],
    ["example.com/kit", "10.0.0", "has to end in /v10"],
    ["example.com/kit/v2", "3.0.0", "has to end in /v3"],
    ["example.com/kit/v22", "2.0.0", "has to end in /v2"],
    ["example.com/kitv2", "2.0.0", "has to end in /v2"],
  ])("release-go.yml checks that Go can serve %s at %s", (goModule, version, refusal) => {
    withTemp((temp) => {
      const dir = "kits/go/kit";
      mkdirSync(join(temp, dir), { recursive: true });
      mkdirSync(join(temp, ".github/scripts"), { recursive: true });
      copyFileSync(join(root, ".github/scripts/release-notes.ts"), join(temp, ".github/scripts/release-notes.ts"));
      writeFileSync(join(temp, dir, "go.mod"), `module ${goModule}\n`);
      writeFileSync(join(temp, dir, "CHANGELOG.md"), `## ${version}\n\n- New.\n`);
      const env = { MODULE: dir, INPUT_VERSION: "", GOWORK: "off" };
      const run = runStep(".github/workflows/release-go.yml", read, temp, env);
      expect(run.status, run.stdout + run.stderr).toBe(refusal === undefined ? 0 : 1);
      expect(run.stdout).toContain(refusal ?? "");
      expect(existsSync(join(temp, "output"))).toBe(refusal === undefined);
    });
  });

  it.each([
    ["publish.yml", "kits/typescript/coding-kit", "package.json", '{ "version": "1.2.3" }'],
    ["release-blood.yml", "kits/blood", "package.blood", 'Package {\n    version: "1.2.3"\n}\n'],
    ["release-python.yml", "kits/python/analyzers", "pyproject.toml", '[project]\nversion = "1.2.3"\n'],
    ["release-rust.yml", "kits/rust/analyzers", "Cargo.toml", '[package]\nversion = "1.2.3"\n'],
    ["release-csharp.yml", "kits/csharp/analyzers", CSPROJ, "    <Version>1.2.3</Version>\n"],
    ["release-kotlin.yml", "kits/kotlin/analyzers", "build.gradle.kts", 'version = "1.2.3"\n'],
    ["release-swift.yml", "kits/swift/analyzers", CLI_SWIFT, '  public static let version = "1.2.3"\n'],
  ])("%s refuses a version without notes", (file, dir, manifest, content) => {
    withTemp((temp) => {
      mkdirSync(dirname(join(temp, dir, manifest)), { recursive: true });
      mkdirSync(join(temp, ".github/scripts"), { recursive: true });
      copyFileSync(join(root, ".github/scripts/release-notes.ts"), join(temp, ".github/scripts/release-notes.ts"));
      writeFileSync(join(temp, dir, manifest), content);
      const status = (changelog: string) => {
        writeFileSync(join(temp, dir, "CHANGELOG.md"), changelog);
        return runStep(`.github/workflows/${file}`, read, temp, {}).status;
      };
      expect(status("## 1.2.2\n\n- Old.\n")).toBe(1);
      expect(existsSync(join(temp, "output"))).toBe(false);
      expect(status("## 1.2.3\n\n- New.\n")).toBe(0);
      expect(readFileSync(join(temp, "output"), "utf8")).toBe("version=1.2.3\n");
    });
  });

  // PyPI would write the first as 1.2.3rc1, and the tag and the release would name another version. NuGet drops `+build`.
  it.each([
    [
      "release-python.yml",
      "kits/python/analyzers",
      "pyproject.toml",
      '[project]\nversion = "@"\n',
      "1.2.3-rc.1",
      "PyPI",
    ],
    [
      "release-python.yml",
      "kits/python/analyzers",
      "pyproject.toml",
      '[project]\nversion = "@"\n',
      "1.2.3+build",
      "PyPI",
    ],
    ["release-rust.yml", "kits/rust/analyzers", "Cargo.toml", '[package]\nversion = "@"\n', "1.2.3-rc.1", undefined],
    ["release-csharp.yml", "kits/csharp/analyzers", CSPROJ, "<Version>@</Version>\n", "1.2.3+build", "NuGet"],
    ["release-csharp.yml", "kits/csharp/analyzers", CSPROJ, "<Version>@</Version>\n", "1.2.3-rc.1", undefined],
  ])(
    "%s takes only a version that its registry keeps as it is: %s/%s %j %s",
    (file, dir, manifest, content, version, refusing) => {
      withTemp((temp) => {
        const status = refusing === undefined ? 0 : 1;
        mkdirSync(dirname(join(temp, dir, manifest)), { recursive: true });
        mkdirSync(join(temp, ".github/scripts"), { recursive: true });
        copyFileSync(join(root, ".github/scripts/release-notes.ts"), join(temp, ".github/scripts/release-notes.ts"));
        writeFileSync(join(temp, dir, manifest), content.replace("@", version));
        writeFileSync(join(temp, dir, "CHANGELOG.md"), `## ${version}\n\n- New.\n`);
        const run = runStep(`.github/workflows/${file}`, read, temp, {});
        expect(run.status, run.stdout + run.stderr).toBe(status);
        expect(run.stdout).toContain(refusing === undefined ? "" : `${refusing} can't serve ${version}`);
        expect(existsSync(join(temp, "output"))).toBe(status === 0);
      });
    },
  );

  // The steps read one line of the manifest, so a second `version = ` at the start of a line would stop each release.
  it.each([
    ["kits/python/analyzers/pyproject.toml", "coding-kit"],
    ["kits/rust/analyzers/Cargo.toml", "coding-kit"],
  ])("%s names the package %s and has one version", (manifest, name) => {
    const text = readFileSync(join(root, manifest), "utf8");
    expect(text).toContain(`\nname = "${name}"\n`);
    expect(text.match(/^version = "\d+\.\d+\.\d+.*"$/gm)).toHaveLength(1);
  });

  it.each([
    [`kits/csharp/analyzers/${CSPROJ}`, "    <PackageId>coding-kit</PackageId>", /^ *<Version>.+<\/Version>$/gm],
    ["kits/kotlin/analyzers/settings.gradle.kts", 'rootProject.name = "coding-kit-kotlin"', undefined],
    ["kits/kotlin/analyzers/build.gradle.kts", 'group = "dev.codingkit"', /^version = ".+"$/gm],
    [`kits/swift/analyzers/${CLI_SWIFT}`, "public enum CLI {", /^ *public static let version = ".+"$/gm],
  ])("%s has the line %j, and one version", (manifest, line, version) => {
    const text = readFileSync(join(root, manifest), "utf8");
    expect(text.split("\n")).toContain(line);
    if (version !== undefined) expect(text.match(version)).toHaveLength(1);
  });

  it("asks the Go proxy only after the release made the tag, with no rights", () => {
    const { text, ids } = readJob("release-go.yml", "proxy");
    expect(ids).toEqual(["module", "release", "proxy"]);
    expect(text).toContain("\n    needs: [module, release]\n");
    expect(text).toContain("\n    permissions: {}\n");
    expect(text).toContain('run: GOPROXY=https://proxy.golang.org go list -m "$GO_MODULE@v$VERSION"\n');
    for (const id of ["module", "release"]) expect(readJob("release-go.yml", id).text).not.toContain("GOPROXY");
    expect(readJob("release-go.yml", "release").text).not.toMatch(/\bgo (?:list|test|run|build)\b/);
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

/** The files of a GitHub Release, in the order of their names. */
function releaseFiles(workflow: string, version: string): readonly string[] {
  const built = {
    [CSHARP]: [`coding-kit.${version}.nupkg`],
    [KOTLIN]: [`coding-kit-kotlin-${version}.jar`],
    [SWIFT]: [`coding-kit-swift-${version}-linux-x86_64.tar.gz`, `coding-kit-swift-${version}-macos-arm64.tar.gz`],
  }[workflow];
  return built === undefined ? [] : ["SHA256SUMS", ...built];
}

describe.each([CSHARP, KOTLIN, SWIFT])("%s", (workflow) => {
  const CHECK = "Check the files, and write their checksums";
  const built = releaseFiles(workflow, "1.2.3").slice(1);

  it("checks the files right before it writes the release", () => {
    const steps = [
      ...(jobBlocks(readFileSync(join(root, workflow), "utf8")).get("release") ?? "").matchAll(/^ {6}- name: (.+)$/gm),
    ].map((match) => match[1]);
    expect(steps.slice(-2)).toEqual([CHECK, WRITE]);
  });

  it.each<[string, readonly string[], number]>([
    ["takes the files that were built", built, 0],
    ["refuses a missing file", built.slice(1), 1],
    ["refuses a file beside them", [...built, "other.zip"], 1],
    ["refuses the files of another version", releaseFiles(workflow, "1.2.4").slice(1), 1],
  ])("%s", (_name, files, status) => {
    withTemp((temp) => {
      const dist = join(temp, "dist");
      mkdirSync(dist);
      for (const file of files) writeFileSync(join(dist, file), `${file}\n`);
      const run = runStep(workflow, CHECK, temp, { VERSION: "1.2.3" });
      expect(run.status, run.stdout + run.stderr).toBe(status);
      if (status !== 0) {
        expect(run.stdout).toContain("::error::Expected exactly ");
        return;
      }
      const sums = readFileSync(join(dist, "SHA256SUMS"), "utf8").trimEnd().split("\n");
      expect(sums.map((line) => line.replace(/^[0-9a-f]{64} {2}/, ""))).toEqual(built);
      expect(spawnSync("shasum", ["-a", "256", "--check", "SHA256SUMS"], { cwd: dist }).status).toBe(0);
    });
  });
});

// The README's badges find a release by its title, and only the npm package may be the Latest one.
it.each([
  [".github/workflows/publish.yml", "", "v", "0.4.0", "coding-kit@0.4.0"],
  [".github/workflows/publish.yml", "", "v", "0.5.0-rc.1", "coding-kit@0.5.0-rc.1"],
  [".github/workflows/publish.yml", "", "v", "0.4.0+a-b", "coding-kit@0.4.0+a-b"],
  [".github/workflows/release-blood.yml", "", "kits/blood/v", "0.4.0", "coding-kit-blood@v0.4.0"],
  [".github/workflows/release-blood.yml", "", "kits/blood/v", "0.5.0-rc.1", "coding-kit-blood@v0.5.0-rc.1"],
  [".github/workflows/release-go.yml", "kits/go/analyzers", "kits/go/analyzers/v", "0.4.0", "coding-kit-go@v0.4.0"],
  [
    ".github/workflows/release-go.yml",
    "kits/go/validate",
    "kits/go/validate/v",
    "0.4.0",
    "coding-kit-validate-go@v0.4.0",
  ],
  [
    ".github/workflows/release-go.yml",
    "kits/go/validate",
    "kits/go/validate/v",
    "0.5.0-rc.1",
    "coding-kit-validate-go@v0.5.0-rc.1",
  ],
  [".github/workflows/release-go.yml", "kits/go/other", "kits/go/other/v", "0.1.0", "kits/go/other@v0.1.0"],
  [PYTHON, "", "kits/python/analyzers/v", "0.1.0", "coding-kit-python@v0.1.0"],
  [RUST, "", "kits/rust/analyzers/v", "0.1.0", "coding-kit-rust@v0.1.0"],
  [RUST, "", "kits/rust/analyzers/v", "0.2.0-rc.1", "coding-kit-rust@v0.2.0-rc.1"],
  [CSHARP, "", "kits/csharp/analyzers/v", "0.6.0", "coding-kit-csharp@v0.6.0"],
  [CSHARP, "", "kits/csharp/analyzers/v", "0.7.0-rc.1", "coding-kit-csharp@v0.7.0-rc.1"],
  [KOTLIN, "", "kits/kotlin/analyzers/v", "0.6.0", "coding-kit-kotlin@v0.6.0"],
  [KOTLIN, "", "kits/kotlin/analyzers/v", "0.7.0-rc.1", "coding-kit-kotlin@v0.7.0-rc.1"],
  [SWIFT, "", "kits/swift/analyzers/v", "0.6.0", "coding-kit-swift@v0.6.0"],
  [SWIFT, "", "kits/swift/analyzers/v", "0.7.0-rc.1", "coding-kit-swift@v0.7.0-rc.1"],
  [TEMPLATE, "", "v", "0.4.0", "v0.4.0"],
  [TEMPLATE, "", "v", "0.5.0-rc.1", "v0.5.0-rc.1"],
])("%s %s releases the tag %s%s as %s, on the commit that it checked", (workflow, module, prefix, version, title) => {
  withTemp((temp) => {
    writeFileSync(join(temp, "gh"), GH, { mode: 0o755 });
    // What a release holds beside its notes. GitHub makes one with its files, so nobody finds it without them.
    const files = releaseFiles(workflow, version).map((file) => join(temp, "dist", file));
    mkdirSync(join(temp, "dist"));
    for (const file of files) writeFileSync(file, "");
    const release = (state: Record<string, string>) => {
      rmSync(join(temp, "written"), { force: true });
      const github = { TAG: `${prefix}${version}`, AFTER: "abc123", ANSWER: NO_TAG, ...state };
      const env = {
        MODULE: module,
        VERSION: version,
        GH_REPO: "example/app",
        GITHUB_SHA: "abc123",
        ...github,
      };
      const run = runStep(workflow, WRITE, temp, env);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      return run.stdout.trim().split("\n");
    };
    const isNpm = prefix === "v";
    const want = [
      `${prefix}${version}`,
      "--target",
      "abc123",
      ...(isNpm ? [] : ["--latest=false"]),
      "--title",
      title,
      "--notes-file",
      join(temp, workflow === TEMPLATE ? "package" : "notes", "notes.md"),
      ...(version.includes("-rc") ? ["--prerelease"] : []),
    ];
    expect(release({ EXISTS: "1", BEFORE: "" })).toEqual(["release", "create", ...want, ...files]);
    const upload = files.length === 0 ? [] : ["release", "upload", `${prefix}${version}`, "--clobber", ...files];
    expect(release({ EXISTS: "0", BEFORE: "abc123" })).toEqual(["release", "edit", ...want, ...upload]);
  });
});

describe.each([NPM, TEMPLATE])("%s", (workflow) => {
  const main = { NAME: "coding-kit", VERSION: "1.2.3", GITHUB_REF: "refs/heads/main" };
  it.each<[string, Record<string, unknown>, Record<string, string>, Record<string, string>, string | undefined]>([
    ["passes a package without install scripts", {}, { "docs/x.gyp": "" }, main, undefined],
    ["passes a prerelease", { version: "1.2.3-rc.1+b" }, {}, { ...main, VERSION: "1.2.3-rc.1+b" }, undefined],
    ["refuses another version than the checked one", { version: "1.2.4" }, {}, main, "does not match"],
    ["refuses a package when no version was checked", {}, {}, { ...main, VERSION: "" }, "does not match"],
    ["refuses no semantic version", { version: "1.2" }, {}, { ...main, VERSION: "1.2" }, "Unexpected package"],
    ["refuses a package without a name", { name: "" }, {}, main, "Unexpected package"],
    [
      "refuses another name than the built package",
      { name: "other-pkg" },
      {},
      main,
      workflow === NPM ? "Unexpected package" : "does not match",
    ],
    ["refuses another ref than main", {}, {}, { ...main, GITHUB_REF: "refs/heads/side" }, "Refusing to publish from"],
    ["refuses an install script", { scripts: { postinstall: "x" } }, {}, main, "install scripts"],
    ["refuses a .gyp file, which npm builds on install", {}, { "binding.gyp": "{}" }, main, "install scripts"],
    ["refuses a symlink inside the tarball", {}, { "dist/link": "->/etc/hosts" }, main, "Unexpected files in tarball"],
  ])("%s", (_name, fields, files, env, refusal) => {
    const temp = mkdtempSync(join(tmpdir(), "release-"));
    try {
      const base = { name: "coding-kit", version: "1.2.3", scripts: { build: "tsc" } };
      const manifest = JSON.stringify({ ...base, ...fields });
      for (const [file, content] of Object.entries({ "package.json": manifest, ...files })) {
        const path = join(temp, "package", file);
        mkdirSync(dirname(path), { recursive: true });
        if (content.startsWith("->")) symlinkSync(content.slice(2), path);
        else writeFileSync(path, content);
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
          ...env,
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

  it("refuses extra tarballs, non-package/ entries, path traversal, and hardlinks", () => {
    const runInspect = (temp: string) =>
      runStep(workflow, "Inspect tarball manifest as data", temp, {
        ...main,
        GITHUB_STEP_SUMMARY: join(temp, "summary.md"),
      });

    // Two tarballs in artifact
    withTemp((temp) => {
      const manifest = JSON.stringify({ name: "coding-kit", version: "1.2.3" });
      packFiles(temp, "package/a.tgz", { "package/package.json": manifest });
      copyFileSync(join(temp, "package/a.tgz"), join(temp, "package/b.tgz"));
      const run = runInspect(temp);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("Expected exactly 1 tarball");
    });

    // Entry outside package/
    withTemp((temp) => {
      const manifest = JSON.stringify({ name: "coding-kit", version: "1.2.3" });
      packFiles(temp, "package/a.tgz", { "package/package.json": manifest, "other/evil.js": "" });
      const run = runInspect(temp);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("Unexpected files in tarball");
      expect(run.stdout).toContain("other/evil.js");
    });

    // Path traversal inside package/
    withTemp((temp) => {
      const src = join(temp, "src");
      mkdirSync(join(src, "package"), { recursive: true });
      mkdirSync(join(temp, "package"), { recursive: true });
      writeFileSync(join(src, "package/package.json"), JSON.stringify({ name: "coding-kit", version: "1.2.3" }));
      writeFileSync(join(src, "evil.js"), "");
      expect(
        spawnSync("tar", ["-czPf", join(temp, "package/a.tgz"), "package/package.json", "package/../evil.js"], {
          cwd: src,
        }).status,
      ).toBe(0);
      const run = runInspect(temp);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("Unexpected files in tarball");
      expect(run.stdout).toContain("package/../evil.js");
    });

    // Hardlink inside package/
    withTemp((temp) => {
      const src = join(temp, "src");
      mkdirSync(join(src, "package"), { recursive: true });
      mkdirSync(join(temp, "package"), { recursive: true });
      writeFileSync(join(src, "package/package.json"), JSON.stringify({ name: "coding-kit", version: "1.2.3" }));
      linkSync(join(src, "package/package.json"), join(src, "package/dup.json"));
      expect(spawnSync("tar", ["-czf", join(temp, "package/a.tgz"), "package"], { cwd: src }).status).toBe(0);
      const run = runInspect(temp);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("Unexpected files in tarball");
    });
  });
});

// npm refuses to make an older version `latest`, but only while the command names no tag (npm's lib/commands/publish.js).
describe.each([NPM, TEMPLATE])("%s", (workflow) => {
  it.each([
    ["1.2.3", []],
    ["1.2.3+build-5", []],
    ["1.2.3-rc.1", ["--tag", "next"]],
  ])("leaves the npm tag of a release to npm, and gives a prerelease its own: %s", (version, npmTag) => {
    const temp = mkdtempSync(join(tmpdir(), "publish-"));
    try {
      writeFileSync(join(temp, "npm"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
      mkdirSync(join(temp, "package"));
      writeFileSync(join(temp, "package", "a.tgz"), "");
      const run = spawnSync("bash", ["-eo", "pipefail", "-c", stepScript(workflow, "Publish with OIDC provenance")], {
        encoding: "utf8",
        env: {
          PATH: `${temp}:${String(process.env["PATH"])}`,
          RUNNER_TEMP: temp,
          VERSION: version,
        },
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

describe.each([NPM, TEMPLATE])("%s", (workflow) => {
  it.each([
    ["has the version", "echo 1.2.3", 1, "npm already has coding-kit@1.2.3"],
    ["has only other versions", "echo 'npm error code E404' >&2; exit 1", 0, ""],
    ["has only other versions, and an older npm says nothing", "exit 0", 0, ""],
    ["can't be reached", "echo 'npm error code ENOTFOUND' >&2; exit 1", 1, "npm didn't say"],
  ])("asks npm for the version before it builds: npm %s", (_name, npm, status, refusal) => {
    withTemp((temp) => {
      writeFileSync(join(temp, "npm"), `#!/bin/sh\n[ "$*" = "view coding-kit@1.2.3 version" ] || exit 9\n${npm}\n`, {
        mode: 0o755,
      });
      writeFileSync(join(temp, "git"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const run = runStep(workflow, RELEASED, temp, { NAME: "coding-kit", VERSION: "1.2.3" });
      expect(run.status, run.stderr).toBe(status);
      expect(run.stdout).toContain(refusal);
    });
  });
});

/**
 * Stands in for `curl`, and answers with the HTTP status STATUS for URL. Without one it fails as curl does when it gets
 * no answer. The arguments go to a file, one on each line.
 */
const CURL = String.raw`#!/bin/sh
printf '%s\n' "$@" > "$RUNNER_TEMP/asked"
for last; do :; done
[ "$last" = "$URL" ] || exit 9
[ -n "$STATUS" ] || { printf 000; exit 6; }
printf '%s' "$STATUS"
`;

describe.each([
  [PYTHON, "PyPI", "https://pypi.org/pypi/coding-kit/1.2.3/json", "coding-kit==1.2.3"],
  [RUST, "crates.io", "https://crates.io/api/v1/crates/coding-kit/1.2.3", "coding-kit@1.2.3"],
])("%s", (workflow, registry, url, version) => {
  it.each([
    ["has the version", "200", 1, `${registry} already has ${version}.`],
    ["has only other versions", "404", 0, ""],
    ["is down", "503", 1, `${registry} didn't say whether it has ${version} (HTTP 503).`],
    ["refuses to answer", "403", 1, `${registry} didn't say whether it has ${version} (HTTP 403).`],
    ["sends it elsewhere", "301", 1, `${registry} didn't say whether it has ${version} (HTTP 301).`],
    ["can't be reached", "", 1, `${registry} didn't say whether it has ${version} (HTTP 000).`],
  ])(`asks ${registry} for the version before it builds: it %s`, (_name, answer, status, refusal) => {
    withTemp((temp) => {
      writeFileSync(join(temp, "curl"), CURL, { mode: 0o755 });
      writeFileSync(join(temp, "git"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const env = {
        VERSION: "1.2.3",
        GITHUB_REPOSITORY: "example/app",
        STATUS: answer,
        URL: url,
      };
      const run = runStep(workflow, RELEASED, temp, env);
      expect(run.status, run.stdout + run.stderr).toBe(status);
      expect(run.stdout).toContain(refusal);
      // Both enforce HTTPS + TLS 1.2+; crates.io also requires a User-Agent.
      const asked = readFileSync(join(temp, "asked"), "utf8");
      expect(asked).toContain("--proto\n=https\n");
      expect(asked).toContain("--tlsv1.2\n");
      expect(asked.includes("--user-agent\nrelease-rust (https://github.com/example/app)\n")).toBe(workflow === RUST);
    });
  });
});

describe.each([
  [NPM, ["Publish with OIDC provenance"]],
  [TEMPLATE, ["Publish with OIDC provenance"]],
  [PYTHON, ["Publish with OIDC attestations"]],
  [RUST, ["Get a crates.io token that lives as long as this job", "Publish the crate, and build nothing"]],
  [CSHARP, ["Get a NuGet key that lives for an hour", "Publish the package"]],
])("%s", (workflow, last) => {
  // The `release` job can't make the tag of a commit whose workflows differ from main's, and the registry keeps the
  // version.
  it("asks for the head of main right before it publishes", () => {
    const publish = jobBlocks(readFileSync(join(root, workflow), "utf8")).get("publish") ?? "";
    const steps = publish.split(/^ {6}- /m).slice(-1 - last.length);
    expect(steps.map((step) => /^name: (.+)$/m.exec(step)?.[1])).toEqual([MOVED, ...last]);
    for (const step of steps) expect(step).not.toMatch(/^ {8}(?:if|continue-on-error):/m);
  });

  it.each([
    ["passes while main is at the tested commit", "abc123", 0, ""],
    ["refuses when main moved on", "def456", 1, "main is at def456 now, and this run tested abc123"],
    ["refuses when GitHub gives no answer", "", 2, ""],
  ])("%s", (_name, head, status, refusal) => {
    withTemp((temp) => {
      const stub = (args: string, answer: string) =>
        `#!/bin/sh\n[ "$*" = "${args}" ] || exit 9\n[ -n "$HEAD" ] || exit 2\nprintf '${answer}' "$HEAD"\n`;
      const url = "https://github.com/example/app.git";
      const git = stub(`ls-remote --exit-code ${url} refs/heads/main`, String.raw`%s\trefs/heads/main\n`);
      const gh = stub("api repos/example/app/commits/heads/main --jq .sha", String.raw`%s\n`);
      for (const [tool, script] of Object.entries({ git, gh })) {
        writeFileSync(join(temp, tool), script, { mode: 0o755 });
      }
      const env = { HEAD: head, GITHUB_REPOSITORY: "example/app", GITHUB_SHA: "abc123" };
      const run = runStep(workflow, MOVED, temp, env);
      expect(run.status, run.stdout + run.stderr).toBe(status);
      expect(run.stdout).toContain(refusal);
    });
  });

  it("publishes from its own environment, with no checkout and no right that it doesn't need", () => {
    const jobs = jobBlocks(readFileSync(join(root, workflow), "utf8"));
    const publish = jobs.get("publish") ?? "";
    const environment = { [PYTHON]: "pypi", [RUST]: "crates-io", [CSHARP]: "nuget" }[workflow] ?? "npm";
    expect(publish).toContain(`\n    environment: ${environment}\n`);
    const rights = /^ {4}permissions:\n((?: {6}.+\n)+) {4}env:$/m.exec(publish)?.[1]?.match(/^ {6}\S.+?(?= #|$)/gm);
    // Cargo publishes from a checkout, and NuGet's client comes from an installer in one.
    const checksOut = workflow === RUST || workflow === CSHARP;
    // The template may run in a private repository, and a checkout needs `contents: read` too.
    const wanted = ["id-token: write", ...(workflow === TEMPLATE || checksOut ? ["contents: read"] : [])];
    expect(rights?.map((right) => right.trim())).toEqual(wanted);
    // Neither of these two jobs compiles anything, which has a test of its own below.
    expect(publish.includes("actions/checkout@")).toBe(checksOut);
    expect([...jobs].filter(([, job]) => job.includes("id-token: write")).map(([id]) => id)).toEqual(["publish"]);
  });
});

/** Packs the files, in the format that the name of the archive says. A content that starts with `->` is a link. */
function packFiles(temp: string, archive: string, files: Readonly<Record<string, string>>): void {
  const source = join(temp, "source", archive);
  for (const [file, content] of Object.entries(files)) {
    const path = join(source, file);
    mkdirSync(dirname(path), { recursive: true });
    if (content.startsWith("->")) symlinkSync(content.slice(2), path);
    else writeFileSync(path, content);
  }
  mkdirSync(dirname(join(temp, archive)), { recursive: true });
  const [tool, flags] = /\.(?:whl|nupkg)$/.test(archive) ? ["zip", "-qryD"] : ["tar", "-czf"];
  // By name, as a build does it: in an archive of `.` GNU tar finds no `package/README.md`, only `./package/README.md`.
  const packed = spawnSync(tool, [flags, join(temp, archive), ...readdirSync(source)], {
    cwd: source,
    encoding: "utf8",
  });
  expect(packed.status, packed.stderr).toBe(0);
}

// Each archive of a package is scanned, so each holds the bad file once while the other is clean.
describe.each([
  [NPM, "pack/orders-1.2.3.tgz", undefined],
  [TEMPLATE, "pack/orders-1.2.3.tgz", undefined],
  [PYTHON, "dist/orders-1.2.3.tar.gz", "dist/orders-1.2.3-py3-none-any.whl"],
  [PYTHON, "dist/orders-1.2.3-py3-none-any.whl", "dist/orders-1.2.3.tar.gz"],
  [RUST, "target/package/orders-1.2.3.crate", undefined],
  [CSHARP, "dist/orders.1.2.3.nupkg", undefined],
])("%s scans %s", (workflow, archive, other) => {
  // Built at run time, so that this file holds no token of its own.
  const token = ["ghp", "k9Qz7Lm2Xw4RtB8vN3cY6hJ5dF1sG0pAeUiO"].join("_");

  // What only the language of this package leaves behind.
  const own: [string, Record<string, string>, string][] = [];
  if (workflow === PYTHON)
    own.push(
      ["refuses a virtual environment", { ".venv/pyvenv.cfg": "version = 3.15\n" }, ".venv"],
      // betterleaks reads neither of these two folders by itself.
      [
        "refuses a virtual environment of another name",
        { "venv/lib/python3.15/site-packages/accounts.py": `"${token}"\n` },
        "site-packages",
      ],
      ["refuses a token in the metadata", { "../orders-1.2.3.dist-info/METADATA": `"${token}"\n` }, "github"],
    );
  if (workflow === RUST) own.push(["refuses a build", { "target/debug/orders": "" }, "target"]);

  it.each<[string, Record<string, string>, string | undefined]>([
    ["passes a package with no secret", { "dist/index.js": "export const port = 5432;\n" }, undefined],
    ["passes an example of an env file", { ".env.example": "DATABASE_URL=\n" }, undefined],
    ["refuses a token in a build", { "dist/index.js": `export const token = "${token}";\n` }, "github"],
    ["refuses an env file, whatever it holds", { ".env": "PORT=5432\n" }, ".env"],
    ["refuses an env file in a folder", { "dist/.env.production": "PORT=5432\n" }, ".env.production"],
    // betterleaks reads no node_modules, so a secret in there would pass.
    ["refuses bundled dependencies", { "node_modules/accounts/index.js": `"${token}"\n` }, "node_modules"],
    ["refuses dependencies in a build", { "dist/node_modules/accounts/index.js": `"${token}"\n` }, "node_modules"],
    ...own,
  ])("%s", (_name, files, refusal) => {
    const temp = mkdtempSync(join(tmpdir(), "scan-"));
    try {
      const manifest = { "package/README.md": "# Orders\n" };
      const inside = Object.entries(files).map(([file, content]) => [`package/${file}`, content] as const);
      packFiles(temp, archive, { ...manifest, ...Object.fromEntries(inside) });
      if (other !== undefined) packFiles(temp, other, manifest);
      const script = stepScript(workflow, "Scan the packed files for secrets (betterleaks)");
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

  it("scans it before anyone else can get it", () => {
    const steps = [...readFileSync(join(root, workflow), "utf8").matchAll(/^ {6}- name: (.+)$/gm)].map(
      ([, name]) => name,
    );
    const at = (name: string): number => steps.indexOf(name);
    const scan = at("Scan the packed files for secrets (betterleaks)");
    const [pack, upload] = {
      [TEMPLATE]: [
        "Verify package exports (publint & attw) and pack tarball",
        "Upload packed tarball and release notes",
      ],
      [PYTHON]: ["Build and smoke-test the exact release files", "Upload the wheel and the sdist"],
      [RUST]: ["Package and smoke-test the exact release crate", "Upload the packaged crate"],
      [CSHARP]: ["Pack and smoke-test the exact release package", "Upload the package"],
    }[workflow] ?? ["Pack and smoke-test exact release tarball", "Upload packed tarball"];
    expect(at(String(pack))).toBeGreaterThan(0);
    expect(scan).toBeGreaterThan(at(String(pack)));
    expect(scan).toBeLessThan(at(String(upload)));
  });
});

describe("the workflow that publishes to PyPI", () => {
  const WHEEL = "dist/coding_kit-1.2.3-py3-none-any.whl";
  const SDIST = "dist/coding_kit-1.2.3.tar.gz";
  const fields = (name: string, version: string) =>
    `Metadata-Version: 2.4\nName: ${name}\nVersion: ${version}\n\n# Kit\n\nName: other\nVersion: 9.9.9\n`;
  const right = fields("coding-kit", "1.2.3");
  const main = { VERSION: "1.2.3", GITHUB_REF: "refs/heads/main" };
  const inspect = (temp: string, env: Readonly<Record<string, string>>) =>
    runStep(PYTHON, "Inspect the package metadata as data", temp, {
      ...env,
      GITHUB_STEP_SUMMARY: join(temp, "summary.md"),
    });

  // pip runs a `.pth` file at each start of Python, and puts what `.data` holds where it says.
  it.each<[string, string, string, string]>([
    ["a .pth file", WHEEL, "kit.pth", "import os\n"],
    ["a data folder", WHEEL, "coding_kit-1.2.3.data/data/lib/kit.pth", "import os\n"],
    ["the module of another package", WHEEL, "requests/__init__.py", ""],
    ["a link", WHEEL, "coding_kit/keys", "->/etc/hosts"],
    ["a file outside its folder", SDIST, "setup.py", ""],
    ["a link", SDIST, "coding_kit-1.2.3/keys", "->/etc/hosts"],
  ])("refuses %s in %s", (_name, archive, file, content) => {
    withTemp((temp) => {
      const wheel = { "coding_kit/__init__.py": "", "coding_kit-1.2.3.dist-info/METADATA": right };
      const sdist = { "coding_kit-1.2.3/PKG-INFO": right };
      packFiles(temp, WHEEL, { ...wheel, ...(archive === WHEEL ? { [file]: content } : {}) });
      packFiles(temp, SDIST, { ...sdist, ...(archive === SDIST ? { [file]: content } : {}) });
      const run = inspect(temp, main);
      expect(run.status, run.stdout + run.stderr).toBe(1);
      expect(run.stdout).toContain("::error::Unexpected files in the package: ");
      expect(run.stdout).toContain(file);
    });
  });

  it("refuses a path that leaves the folder it starts in", () => {
    withTemp((temp) => {
      packFiles(temp, WHEEL, { "coding_kit-1.2.3.dist-info/METADATA": right });
      const files = { "coding_kit-1.2.3/PKG-INFO": right, "setup.py": "" };
      packFiles(temp, SDIST, files);
      // `-P` keeps the `..` in the name.
      const names = ["coding_kit-1.2.3/PKG-INFO", "coding_kit-1.2.3/../setup.py"];
      const cwd = join(temp, "source", SDIST);
      expect(spawnSync("tar", ["-czPf", join(temp, SDIST), ...names], { cwd }).status).toBe(0);
      const run = inspect(temp, main);
      expect(run.status, run.stdout + run.stderr).toBe(1);
      expect(run.stdout).toContain("Unexpected files in the package: coding_kit-1.2.3/../setup.py\n");
    });
  });

  it.each<[string, Record<string, string>, Record<string, string>, string | undefined]>([
    ["passes the wheel and the sdist of the version", { [WHEEL]: right, [SDIST]: right }, main, undefined],
    ["refuses a missing sdist", { [WHEEL]: right }, main, "Expected exactly"],
    ["refuses a missing wheel", { [SDIST]: right }, main, "Expected exactly"],
    [
      "refuses a wheel for one platform beside them",
      {
        [WHEEL]: right,
        [SDIST]: right,
        "dist/coding_kit-1.2.3-cp315-cp315-linux_x86_64.whl": right,
      },
      main,
      "Expected exactly",
    ],
    [
      "refuses another version than the checked one",
      { [WHEEL]: right, [SDIST]: right },
      { ...main, VERSION: "1.2.4" },
      "Expected exactly",
    ],
    [
      "refuses a package when no version was checked",
      { [WHEEL]: right, [SDIST]: right },
      { ...main, VERSION: "" },
      "Expected exactly",
    ],
    [
      "refuses a wheel of another package",
      { [WHEEL]: fields("other", "1.2.3"), [SDIST]: right },
      main,
      "metadata: other==1.2.3",
    ],
    [
      "refuses an sdist of another version",
      { [WHEEL]: right, [SDIST]: fields("coding-kit", "1.2.4") },
      main,
      "metadata: coding-kit==1.2.4",
    ],
    [
      "refuses another ref than main",
      { [WHEEL]: right, [SDIST]: right },
      { ...main, GITHUB_REF: "refs/heads/side" },
      "Refusing to publish from",
    ],
  ])("%s", (_name, archives, env, refusal) => {
    withTemp((temp) => {
      for (const [archive, content] of Object.entries(archives)) {
        const file = archive.endsWith(".whl") ? "coding_kit-1.2.3.dist-info/METADATA" : "coding_kit-1.2.3/PKG-INFO";
        packFiles(temp, archive, { [file]: content });
      }
      const run = inspect(temp, env);
      expect(run.status, run.stdout + run.stderr).toBe(refusal === undefined ? 0 : 1);
      expect(run.stdout).toContain(refusal ?? "");
    });
  });

  it("publishes the inspected folder with attestations, and with no stored token", () => {
    const steps = readJob("release-python.yml", "publish").text.trimEnd().split("\n      - ");
    expect(steps.at(-1)?.replace(/@[0-9a-f]{40} # .+/, "")).toBe(
      [
        "name: Publish with OIDC attestations",
        "        uses: pypa/gh-action-pypi-publish",
        "        with:",
        "          packages-dir: ${{ runner.temp }}/dist",
        "          attestations: true",
        "          print-hash: true",
      ].join("\n"),
    );
    expect(readFileSync(join(root, PYTHON), "utf8")).not.toContain("${{ secrets.");
  });
});

describe("the workflow that publishes to crates.io", () => {
  const CRATE = "crate/coding-kit-1.2.3.crate";
  // As cargo writes it: the names and versions of targets and dependencies are at the start of a line too.
  const manifest = (name: string, version: string) =>
    `[package]\nrust-version = "1.101"\nname = "${name}"\nversion = "${version}"\n\n[[bin]]\nname = "cargo-coding-kit"\npath = "src/main.rs"\n\n[lib]\nname = "other"\n\n[dependencies.syn]\nversion = "9.9.9"\n`;
  const right = manifest("coding-kit", "1.2.3");
  const main = { VERSION: "1.2.3", GITHUB_REF: "refs/heads/main" };

  it.each<[string, string, Record<string, string>, string | undefined]>([
    ["passes the crate of the version", right, main, undefined],
    ["refuses another crate", manifest("other", "1.2.3"), main, "Unexpected crate manifest: other@1.2.3"],
    ["refuses another version in the crate", manifest("coding-kit", "1.2.4"), main, "Unexpected crate manifest"],
    ["refuses another version than the checked one", right, { ...main, VERSION: "1.2.4" }, ""],
    ["refuses a crate when no version was checked", right, { ...main, VERSION: "" }, ""],
    ["refuses another ref than main", right, { ...main, GITHUB_REF: "refs/heads/side" }, "Refusing to publish from"],
  ])("%s", (_name, content, env, refusal) => {
    withTemp((temp) => {
      const source = join(temp, "coding-kit-1.2.3");
      mkdirSync(source);
      mkdirSync(join(temp, "crate"));
      writeFileSync(join(source, "Cargo.toml"), content);
      expect(spawnSync("tar", ["-czf", CRATE, "coding-kit-1.2.3"], { cwd: temp }).status).toBe(0);
      const summary = { GITHUB_STEP_SUMMARY: join(temp, "summary.md") };
      const run = runStep(RUST, "Inspect the crate manifest as data", temp, { ...env, ...summary });
      expect(run.status === 0, run.stdout + run.stderr).toBe(refusal === undefined);
      expect(run.stdout).toContain(refusal ?? "");
      expect(existsSync(summary.GITHUB_STEP_SUMMARY)).toBe(refusal === undefined);
    });
  });

  it("refuses symlinks, hardlinks, path traversal, stray entries, build.rs, and .cargo/config.toml in the crate", () => {
    const inspect = (temp: string) =>
      runStep(RUST, "Inspect the crate manifest as data", temp, {
        ...main,
        GITHUB_STEP_SUMMARY: join(temp, "summary.md"),
      });

    for (const [label, extra] of [
      ["a symlink", { "coding-kit-1.2.3/src/link": "->/etc/hosts" }],
      ["a stray file outside coding-kit-1.2.3/", { "other/Cargo.toml": right }],
      ["build.rs", { "coding-kit-1.2.3/build.rs": "fn main() {}\n" }],
      ["a .cargo/config.toml", { "coding-kit-1.2.3/.cargo/config.toml": "[build]\n" }],
      ["a .cargo/config", { "coding-kit-1.2.3/.cargo/config": "[build]\n" }],
    ] as const) {
      withTemp((temp) => {
        packFiles(temp, CRATE, { "coding-kit-1.2.3/Cargo.toml": right, ...extra });
        const run = inspect(temp);
        expect(run.status, `${label}: ${run.stdout}${run.stderr}`).toBe(1);
        expect(run.stdout).toContain("Unexpected files in the crate");
      });
    }

    // Path traversal inside coding-kit-1.2.3/
    withTemp((temp) => {
      const src = join(temp, "src");
      mkdirSync(join(src, "coding-kit-1.2.3"), { recursive: true });
      mkdirSync(join(temp, "crate"), { recursive: true });
      writeFileSync(join(src, "coding-kit-1.2.3/Cargo.toml"), right);
      writeFileSync(join(src, "evil.rs"), "");
      expect(
        spawnSync("tar", ["-czPf", join(temp, CRATE), "coding-kit-1.2.3/Cargo.toml", "coding-kit-1.2.3/../evil.rs"], {
          cwd: src,
        }).status,
      ).toBe(0);
      const run = inspect(temp);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("Unexpected files in the crate");
      expect(run.stdout).toContain("coding-kit-1.2.3/../evil.rs");
    });

    // Hardlink inside coding-kit-1.2.3/
    withTemp((temp) => {
      const src = join(temp, "src");
      mkdirSync(join(src, "coding-kit-1.2.3"), { recursive: true });
      mkdirSync(join(temp, "crate"), { recursive: true });
      writeFileSync(join(src, "coding-kit-1.2.3/Cargo.toml"), right);
      linkSync(join(src, "coding-kit-1.2.3/Cargo.toml"), join(src, "coding-kit-1.2.3/dup.toml"));
      expect(spawnSync("tar", ["-czf", join(temp, CRATE), "coding-kit-1.2.3"], { cwd: src }).status).toBe(0);
      const run = inspect(temp);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("Unexpected files in the crate");
    });

    // Custom package.build script in Cargo.toml (bare, double-quoted, or single-quoted)
    for (const line of ['build = "custom.rs"', '"build" = "custom.rs"', "'build' = 'custom.rs'"]) {
      withTemp((temp) => {
        const withBuild = right.replace('version = "1.2.3"\n', `version = "1.2.3"\n${line}\n`);
        packFiles(temp, CRATE, { "coding-kit-1.2.3/Cargo.toml": withBuild });
        const run = inspect(temp);
        expect(run.status, line).toBe(1);
        expect(run.stdout).toContain("build script");
      });
    }

    // Semver +build metadata and regex metacharacters in VERSION must be matched literally
    withTemp((temp) => {
      const plusVer = "0.5.0+b";
      const plusCrate = `crate/coding-kit-${plusVer}.crate`;
      packFiles(temp, plusCrate, { [`coding-kit-${plusVer}/Cargo.toml`]: manifest("coding-kit", plusVer) });
      const ok = runStep(RUST, "Inspect the crate manifest as data", temp, {
        ...main,
        VERSION: plusVer,
        GITHUB_STEP_SUMMARY: join(temp, "summary.md"),
      });
      expect(ok.status, ok.stdout + ok.stderr).toBe(0);
    });
    withTemp((temp) => {
      // '.' in VERSION must not match an arbitrary character in the archive prefix.
      packFiles(temp, CRATE, {
        "coding-kit-1.2.3/Cargo.toml": right,
        "coding-kit-1x2x3/evil.rs": "",
      });
      const bad = inspect(temp);
      expect(bad.status).toBe(1);
      expect(bad.stdout).toContain("Unexpected files in the crate");
      expect(bad.stdout).toContain("coding-kit-1x2x3/evil.rs");
    });
  });

  // Cargo packs the crate again when it publishes, so the bytes say that what goes out is what was tested.
  it.each([
    ["passes the crate that was tested", "tested", 0, ""],
    ["refuses a crate that differs from it", "changed", 1, "is not the one that the first job tested"],
  ])("%s", (_name, packed, status, refusal) => {
    withTemp((temp) => {
      mkdirSync(join(temp, "crate"));
      writeFileSync(join(temp, CRATE), "tested");
      const cargo = `#!/bin/sh\nmkdir -p "$RUNNER_TEMP/target/package"\nprintf ${packed} > "$RUNNER_TEMP/target/package/coding-kit-$VERSION.crate"\n`;
      writeFileSync(join(temp, "cargo"), cargo, { mode: 0o755 });
      const run = runStep(RUST, "Refuse a crate that differs from the tested one", temp, {
        CARGO_HOME: join(temp, "cargo-home"),
        VERSION: "1.2.3",
      });
      expect(run.status, run.stdout + run.stderr).toBe(status);
      expect(run.stdout).toContain(refusal);
    });
  });

  it("compiles nothing beside the token, isolates Cargo config, and gives the token only to the last step", () => {
    const { text } = readJob("release-rust.yml", "publish");
    expect(text.match(/^ {10}CARGO_HOME: \$\{\{ runner\.temp \}\}\/cargo-home$/gm)).toHaveLength(2);
    const flags =
      '--locked --no-verify --manifest-path "$manifest" --target-dir "$RUNNER_TEMP/target" --config \'registry.default="crates-io"\' --config \'registries.crates-io.protocol="sparse"\' --config \'http.proxy=""\'';
    const commands = text.match(/^ {10}cargo .+$/gm)?.map((line) => line.trim()) ?? [];
    expect(commands).toEqual([`cargo package ${flags}`, `cargo publish --registry crates-io ${flags}`]);
    expect(text.match(/^ {10}cd "\$RUNNER_TEMP\/cargo-cwd"$/gm)).toHaveLength(2);
    const steps = text.split("\n      - ");
    const auth = steps.findIndex((step) => step.includes("\n        id: auth\n"));
    expect(steps[auth]).toContain("uses: rust-lang/crates-io-auth-action@");
    expect(steps.flatMap((step, i) => (step.includes("steps.auth.outputs.token") ? [i] : []))).toEqual([auth + 1]);
    expect(steps).toHaveLength(auth + 2);
    expect(readFileSync(join(root, RUST), "utf8")).not.toContain("${{ secrets.");
  });
});

describe("the workflow that publishes to NuGet", () => {
  const PACKAGE = "dist/coding-kit.1.2.3.nupkg";
  const nuspec = (id: string, version: string) =>
    `<package>\n  <metadata>\n    <id>${id}</id>\n    <version>${version}</version>\n    <description><id>other</id></description>\n  </metadata>\n</package>\n`;
  const right = {
    "_rels/.rels": "",
    "coding-kit.nuspec": nuspec("coding-kit", "1.2.3"),
    "README.md": "# Kit\n",
    "analyzers/dotnet/cs/CodingKit.Analyzers.dll": "",
    "[Content_Types].xml": "",
    "package/services/metadata/core-properties/nuget.psmdcp": "",
  };
  const main = { VERSION: "1.2.3", GITHUB_REF: "refs/heads/main" };
  const inspect = (temp: string, env: Readonly<Record<string, string>>) =>
    runStep(CSHARP, "Inspect the package as data", temp, { ...env, GITHUB_STEP_SUMMARY: join(temp, "summary.md") });

  /** Stands in for `curl`: answers with STATUS, and writes BODY to the file that `--output` names. */
  const INDEX = String.raw`#!/bin/sh
printf '%s\n' "$@" > "$RUNNER_TEMP/asked"
[ -n "$STATUS" ] || { printf 000; exit 6; }
while [ $# -gt 0 ]; do
  [ "$1" = --output ] && printf '%s' "$BODY" > "$2"
  shift
done
printf '%s' "$STATUS"
`;
  const versions = (...all: readonly string[]) => JSON.stringify({ versions: all });

  it.each<[string, string, string, string, number, string]>([
    ["has the version", "1.2.3", "200", versions("1.2.2", "1.2.3"), 1, "NuGet already has coding-kit 1.2.3."],
    [
      "has it in lower case",
      "1.2.3-RC.1",
      "200",
      versions("1.2.3-rc.1"),
      1,
      "NuGet already has coding-kit 1.2.3-RC.1.",
    ],
    ["has only others that look alike", "1.2.3", "200", versions("1.2.30", "11.2.3", "1.2.3-rc.1"), 0, ""],
    ["has no such package yet", "1.2.3", "404", "", 0, ""],
    ["answers with no list", "1.2.3", "200", "{}", 5, ""],
    ["answers with no JSON", "1.2.3", "200", "<html>", 5, ""],
    ["is down", "1.2.3", "503", "", 1, "NuGet didn't say which versions of coding-kit it has (HTTP 503)."],
    ["sends it elsewhere", "1.2.3", "301", "", 1, "NuGet didn't say which versions of coding-kit it has (HTTP 301)."],
    ["can't be reached", "1.2.3", "", "", 1, "NuGet didn't say which versions of coding-kit it has (HTTP 000)."],
  ])("asks NuGet for the version before it builds: it %s", (_name, version, answer, body, status, refusal) => {
    withTemp((temp) => {
      writeFileSync(join(temp, "curl"), INDEX, { mode: 0o755 });
      writeFileSync(join(temp, "git"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const run = runStep(CSHARP, RELEASED, temp, { VERSION: version, STATUS: answer, BODY: body });
      expect(run.status, run.stdout + run.stderr).toBe(status);
      expect(run.stdout).toContain(refusal);
      const asked = readFileSync(join(temp, "asked"), "utf8");
      expect(asked).toContain("--proto\n=https\n");
      expect(asked).toContain("--tlsv1.2\n");
      expect(asked.trimEnd().split("\n").at(-1)).toBe("https://api.nuget.org/v3-flatcontainer/coding-kit/index.json");
    });
  });

  // MSBuild runs a package's `build/*.props` and `.targets` in each project that installs it.
  it.each<[string, Record<string, string>, Record<string, string>, string | undefined]>([
    ["passes the package of the version", right, main, undefined],
    ["refuses a build file", { ...right, "build/coding-kit.props": "<Project />" }, main, "build/coding-kit.props"],
    ["refuses a build file for all projects", { ...right, "buildTransitive/coding-kit.targets": "" }, main, "buildTr"],
    ["refuses a script", { ...right, "tools/install.ps1": "" }, main, "tools/install.ps1"],
    ["refuses a second analyzer", { ...right, "analyzers/dotnet/cs/Other.dll": "" }, main, "Other.dll"],
    ["refuses a library", { ...right, "lib/netstandard2.0/CodingKit.Analyzers.dll": "" }, main, "lib/netstandard2.0"],
    [
      "refuses a package without its analyzers",
      Object.fromEntries(Object.entries(right).filter(([file]) => !file.endsWith(".dll"))),
      main,
      "CodingKit.Analyzers.dll",
    ],
    [
      "refuses another package",
      { ...right, "coding-kit.nuspec": nuspec("other", "1.2.3") },
      main,
      "Unexpected package metadata: other 1.2.3",
    ],
    [
      "refuses another version in the package",
      { ...right, "coding-kit.nuspec": nuspec("coding-kit", "1.2.4") },
      main,
      "Unexpected package metadata: coding-kit 1.2.4",
    ],
    ["refuses another version than the checked one", right, { ...main, VERSION: "1.2.4" }, "Expected exactly"],
    ["refuses a package when no version was checked", right, { ...main, VERSION: "" }, "Expected exactly"],
    ["refuses another ref than main", right, { ...main, GITHUB_REF: "refs/heads/side" }, "Refusing to publish from"],
  ])("%s", (_name, files, env, refusal) => {
    withTemp((temp) => {
      packFiles(temp, PACKAGE, files);
      const run = inspect(temp, env);
      expect(run.status, run.stdout + run.stderr).toBe(refusal === undefined ? 0 : 1);
      expect(run.stdout).toContain(refusal ?? "");
      expect(existsSync(join(temp, "summary.md"))).toBe(refusal === undefined);
    });
  });

  it("refuses a second package beside it", () => {
    withTemp((temp) => {
      packFiles(temp, PACKAGE, right);
      copyFileSync(join(temp, PACKAGE), join(temp, "dist/other.1.2.3.nupkg"));
      const run = inspect(temp, main);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("Expected exactly coding-kit.1.2.3.nupkg");
    });
  });

  it("pushes the inspected file from an empty folder", () => {
    withTemp((temp) => {
      writeFileSync(join(temp, "dotnet"), '#!/bin/sh\npwd\nls -A\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
      const run = runStep(CSHARP, "Publish the package", temp, { VERSION: "1.2.3", NUGET_API_KEY: "key" });
      expect(run.status, run.stderr).toBe(0);
      const [folder, ...said] = run.stdout.trimEnd().split("\n");
      expect(folder).toMatch(/\/push$/);
      expect(said).toEqual([
        "nuget",
        "push",
        join(temp, "dist", "coding-kit.1.2.3.nupkg"),
        "--api-key",
        "key",
        "--source",
        "https://api.nuget.org/v3/index.json",
      ]);
    });
  });

  it("compiles nothing beside the key, gives it only to the last step, and stores no secret", () => {
    const { text } = readJob("release-csharp.yml", "publish");
    expect(text).not.toMatch(/\bdotnet (?:build|format|msbuild|pack|restore|run|test|tool)\b/);
    const steps = text.split("\n      - ");
    const login = steps.findIndex((step) => step.includes("\n        id: login\n"));
    expect(steps[login]).toContain("uses: NuGet/login@");
    expect(steps[login]).toContain("          user: ${{ vars.NUGET_USER }}");
    expect(steps.flatMap((step, i) => (step.includes("steps.login.outputs.NUGET_API_KEY") ? [i] : []))).toEqual([
      login + 1,
    ]);
    expect(steps).toHaveLength(login + 2);
    // In the script itself it would be a part of the code that bash reads.
    expect(steps[login + 1]).toMatch(/^ {10}NUGET_API_KEY: \$\{\{ steps\.login\.outputs\.NUGET_API_KEY \}\}$/m);
    expect(stepScript(CSHARP, "Publish the package")).not.toContain("${{");
    expect(readFileSync(join(root, CSHARP), "utf8")).not.toContain("secrets.");
  });
});

it.each([KOTLIN, SWIFT])("%s has no registry, so it asks for no token and no environment", (workflow) => {
  expect(readFileSync(join(root, workflow), "utf8")).not.toMatch(/id-token|^ {4}environment:|secrets\./m);
});

// Both programs hold code of other projects, whose licenses ask that their text goes with it.
describe("the licenses in the release files", () => {
  it("packs those of this repository and of swift-syntax beside the Swift program", () => {
    withTemp((temp) => {
      const checkout = join(temp, "kits/swift/analyzers/.build/checkouts/swift-syntax");
      mkdirSync(checkout, { recursive: true });
      writeFileSync(join(checkout, "LICENSE.txt"), "Apache\n");
      writeFileSync(join(temp, "LICENSE"), "MIT\n");
      mkdirSync(join(temp, "bin"));
      writeFileSync(join(temp, "bin/coding-kit-swift"), "program\n");
      writeFileSync(join(temp, "swift"), '#!/bin/sh\necho "$RUNNER_TEMP/bin"\n', { mode: 0o755 });
      const env = { VERSION: "1.2.3", PLATFORM: "linux-x86_64", RUNNER_OS: "Linux", GITHUB_WORKSPACE: temp };
      const run = runStep(SWIFT, "Build the program", temp, env);
      expect(run.status, run.stderr).toBe(0);
      const archive = join(temp, "dist/coding-kit-swift-1.2.3-linux-x86_64.tar.gz");
      const tar = (...args: readonly string[]) => spawnSync("tar", args, { encoding: "utf8" }).stdout;
      expect(tar("-tzf", archive).trimEnd().split("\n")).toEqual([
        "coding-kit-swift",
        "LICENSE",
        "LICENSE-swift-syntax.txt",
      ]);
      expect(tar("-xzOf", archive, "LICENSE", "LICENSE-swift-syntax.txt")).toBe("MIT\nApache\n");
    });
  });

  const texts = ["LICENSE", "licenses/kotlin/LICENSE.txt", "licenses/kotlin/NOTICE.txt"];

  it.each([undefined, ...texts])("takes a JAR only with all of them, here without %s", (missing) => {
    withTemp((temp) => {
      for (const file of texts.filter((text) => text !== missing)) {
        mkdirSync(join(temp, "jar/META-INF", file, ".."), { recursive: true });
        writeFileSync(join(temp, "jar/META-INF", file), "text\n");
      }
      mkdirSync(join(temp, "kits/kotlin/analyzers/build/libs"), { recursive: true });
      const jar = join(temp, "kits/kotlin/analyzers/build/libs/coding-kit-kotlin-1.2.3-all.jar");
      expect(spawnSync("zip", ["-qr", jar, "META-INF"], { cwd: join(temp, "jar") }).status).toBe(0);
      writeFileSync(join(temp, "gradle"), "#!/bin/sh\n", { mode: 0o755 });
      // Answers as the program does: `java -jar <jar> <argument>`.
      const java =
        '#!/bin/sh\ncase "$3" in\n--version) echo "coding-kit-kotlin 1.2.3" ;;\nbad.kt) echo guessable-token; exit 1 ;;\nesac\n';
      writeFileSync(join(temp, "java"), java, { mode: 0o755 });
      const run = runStep(KOTLIN, "Build and smoke-test the exact release JAR", temp, { VERSION: "1.2.3" });
      expect(run.status, run.stdout + run.stderr).toBe(missing === undefined ? 0 : 1);
      expect(run.stdout).toBe(missing === undefined ? "" : `::error::The JAR has no META-INF/${missing}.\n`);
    });
  });
});

describe("the template that publishes to npm", () => {
  const template = TEMPLATE;

  it.each([
    ["the section of the version", "# Changelog\n\n## 1.2.3\n\n- New.\n\n## 1.2.2\n\n- Old.\n", 0, "\n- New.\n\n"],
    ["a version that only starts the same", "## 1.2.30\n\n- Other.\n", 1, ""],
    ["an empty section", "## 1.2.3\n\n## 1.2.2\n\n- Old.\n", 1, "\n"],
  ])("takes the release notes from CHANGELOG.md, before it publishes: %s", (_name, changelog, status, notes) => {
    const temp = mkdtempSync(join(tmpdir(), "notes-"));
    try {
      writeFileSync(join(temp, "CHANGELOG.md"), changelog);
      writeFileSync(join(temp, "package.json"), '{ "name": "@example/kit", "version": "1.2.3" }');
      const run = runStep(template, "Read the version and its release notes", temp, {});
      expect(run.status, run.stderr).toBe(status);
      const output = join(temp, "output");
      expect(existsSync(output) ? readFileSync(output, "utf8") : "").toBe(
        status === 0 ? "name=@example/kit\nversion=1.2.3\n" : "",
      );
      expect(readFileSync(join(temp, "pack", "notes.md"), "utf8")).toBe(notes);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it.each(['{ "name": "kit", "version": "1.2" }', '{ "name": "kit" }', '{ "version": "1.2.3" }'])(
    "refuses the package.json %s",
    (manifest) => {
      withTemp((temp) => {
        writeFileSync(join(temp, "package.json"), manifest);
        const run = runStep(template, "Read the version and its release notes", temp, {});
        expect(run.status).toBe(1);
        expect(run.stdout).toContain("needs a name and a semantic version");
      });
    },
  );

  it("writes the GitHub Release only after npm has the version", () => {
    const jobs = readFileSync(join(root, template), "utf8").split(/^(?= {2}[a-z]+:$)/m);
    const release = jobs.find((job) => job.startsWith("  release:"));
    expect(release).toMatch(/^ {4}needs: \[build, publish\]$/m);
    expect(release?.match(/^ {4}if:.*$/gm)).toEqual([ON_MAIN]);
    expect(jobs.filter((job) => job.includes("contents: write"))).toEqual([release]);
  });
});
