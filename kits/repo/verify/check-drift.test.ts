import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { checkDrift } from "./check-drift.ts";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const ORIGINAL = "failure-threshold: info\nignored: []\ntrustedRegistries:\n  - docker.io\n";
const hash = (text: string): string => createHash("sha256").update(text).digest("hex");

const OVERRIDE = {
  name: "registry",
  reason: "The images come from the company's mirror",
  kit: "  - docker.io\n",
  here: "  - registry.example.com\n",
};

const manifest = (file: object = {}, rest: object = {}): string =>
  JSON.stringify({
    commit: COMMIT,
    files: { ".hadolint.yaml": { from: "kits/docker/.hadolint.yaml", sha256: hash(ORIGINAL), ...file } },
    ...rest,
  });

const messages = (text: string, copy: string | undefined): readonly string[] =>
  checkDrift(text, () => copy).map(({ file, message }) => `${file}: ${message}`);

describe("checkDrift", () => {
  it("passes a copy that nobody changed, also with the line ends of Windows", () => {
    expect(messages(manifest(), ORIGINAL)).toStrictEqual([]);
    expect(messages(manifest(), ORIGINAL.replaceAll("\n", "\r\n"))).toStrictEqual([]);
  });

  it("passes an edit that an override names", () => {
    expect(messages(manifest({ overrides: [OVERRIDE] }), ORIGINAL.replace(OVERRIDE.kit, OVERRIDE.here))).toStrictEqual(
      [],
    );
  });

  it("takes the text of an override as it is, and not as a pattern", () => {
    const kit = "  - docker.io # $& $1\n";
    const original = ORIGINAL.replace(OVERRIDE.kit, () => kit);
    const file = { sha256: hash(original), overrides: [{ ...OVERRIDE, kit, here: "  - (a|b)*\n" }] };
    expect(
      messages(
        manifest(file),
        original.replace(kit, () => "  - (a|b)*\n"),
      ),
    ).toStrictEqual([]);
  });

  it("reports an edit that nobody wrote down, also beside one that has an override", () => {
    const edited = ORIGINAL.replace("info", "error");
    expect(messages(manifest(), edited)).toStrictEqual([expect.stringMatching(/^\.hadolint\.yaml: .*no override/)]);
    expect(messages(manifest({ overrides: [OVERRIDE] }), edited.replace(OVERRIDE.kit, OVERRIDE.here))).toStrictEqual([
      expect.stringContaining("no override"),
    ]);
  });

  it("reports one line at the end of the file", () => {
    expect(messages(manifest(), `${ORIGINAL}\n`)).toHaveLength(1);
  });

  it("reports an override that is stale, and nothing else about that file", () => {
    expect(messages(manifest({ overrides: [OVERRIDE] }), ORIGINAL)).toStrictEqual([
      expect.stringMatching(/override "registry" is stale/),
    ]);
  });

  it("reports an override whose text is there twice", () => {
    const copy = ORIGINAL.replace(OVERRIDE.kit, OVERRIDE.here + OVERRIDE.here);
    expect(messages(manifest({ overrides: [OVERRIDE] }), copy)).toStrictEqual([expect.stringContaining("2 times")]);
  });

  it("reports a file that is gone", () => {
    expect(messages(manifest(), undefined)).toStrictEqual([expect.stringContaining("is gone")]);
  });

  it.each([
    ["no reason", manifest({ overrides: [{ ...OVERRIDE, reason: " " }] }), "reason"],
    ["no text", manifest({ overrides: [{ ...OVERRIDE, here: "" }] }), "here"],
    ["two overrides of one name", manifest({ overrides: [OVERRIDE, OVERRIDE] }), "registry"],
    ["a key that it doesn't know", manifest({ overides: [] }), "overides"],
    ["another key at the top", manifest({}, { file: {} }), '"file"'],
    ["a short commit", manifest({}, { commit: "0123456" }), "commit"],
    ["no hash", manifest({ sha256: "" }), "--record"],
    ["no file at all", manifest({}, { files: {} }), "files"],
    ["a list", "[]", "object"],
    ["an override that changes nothing", manifest({ overrides: [{ ...OVERRIDE, here: OVERRIDE.kit }] }), "nothing"],
    [
      "an override that changes only line ends",
      manifest({ overrides: [{ ...OVERRIDE, here: OVERRIDE.kit.replaceAll("\n", "\r\n") }] }),
      "nothing",
    ],
  ])("refuses a manifest with %s", (_, text, says) => {
    expect(() => checkDrift(text, () => ORIGINAL)).toThrow(says);
  });
});

describe("the paths in a manifest", () => {
  const outside = [
    "",
    " ",
    ".",
    "..",
    "../secret.txt",
    "a/../../secret.txt",
    "/etc/hosts",
    "C:/secret.txt",
    "a\\b",
    "a/",
  ];

  it.each(outside)("refuses the copy %j", (file) => {
    const files = { [file]: { from: "kits/docker/.hadolint.yaml", sha256: hash(ORIGINAL) } };
    expect(() => checkDrift(manifest({}, { files }), () => ORIGINAL)).toThrow("path");
  });

  it.each(outside)("refuses the original %j", (from) => {
    expect(() => checkDrift(manifest({ from }), () => ORIGINAL)).toThrow("from of .hadolint.yaml");
  });

  it("takes names that only look like a way out", () => {
    const files = { "..a/b..c/.d": { from: "kits/...", sha256: hash(ORIGINAL) } };
    expect(checkDrift(manifest({}, { files }), () => ORIGINAL)).toStrictEqual([]);
  });
});

const root = mkdtempSync(join(tmpdir(), "check-drift-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const git = (cwd: string, ...args: readonly string[]): string =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      PATH: process.env["PATH"],
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  }).trim();

const run = (cwd: string, ...args: readonly string[]): { readonly status: number | null; readonly text: string } => {
  const res = spawnSync(process.execPath, [join(import.meta.dirname, "check-drift.ts"), ...args], {
    cwd,
    encoding: "utf8",
    timeout: 4000,
  });
  return { status: res.status, text: res.stdout + res.stderr };
};

const says = (res: ReturnType<typeof run>, status: number, text: string): void => {
  expect(res.text).toContain(text);
  expect(res.status).toBe(status);
};

describe("the script, from the first copy to an upgrade", () => {
  const kit = join(root, "coding-kit");
  const app = join(root, "app");
  const upstream = join(kit, "kits/docker/.hadolint.yaml");
  mkdirSync(join(kit, "kits/docker"), { recursive: true });
  mkdirSync(app);
  git(kit, "init", "-q");
  const publish = (text: string): string => {
    writeFileSync(upstream, text);
    git(kit, "add", ".");
    git(kit, "commit", "-qm", "chore: publish");
    return git(kit, "rev-parse", "HEAD");
  };
  const first = publish(ORIGINAL);
  const path = join(app, ".coding-kit.json");
  const copy = join(app, ".hadolint.yaml");
  const read = (): unknown => JSON.parse(readFileSync(path, "utf8"));

  it("fails without a manifest", () => {
    expect(run(app).status).toBe(2);
    says(run(app), 2, ".coding-kit.json");
  });

  it("records what was copied, from the commit and not from an edited file beside it", () => {
    writeFileSync(copy, ORIGINAL);
    writeFileSync(path, JSON.stringify({ files: { ".hadolint.yaml": { from: "kits/docker/.hadolint.yaml" } } }));
    writeFileSync(upstream, "not committed\n");
    expect(run(app, "--kit=../coding-kit", "--record").status).toBe(0);
    expect(read()).toStrictEqual({
      commit: first,
      files: { ".hadolint.yaml": { from: "kits/docker/.hadolint.yaml", sha256: hash(ORIGINAL) } },
    });
    expect(run(app)).toMatchObject({ status: 0, text: "ok: 1 copied file is the kit's, with 0 overrides\n" });
  });

  it("names the first line that differs when it has the kit", () => {
    writeFileSync(copy, ORIGINAL.replace("ignored: []", "ignored: [DL3008]"));
    expect(run(app).status).toBe(1);
    says(run(app, "--kit=../coding-kit"), 1, "line 2 of kits/docker/.hadolint.yaml");
    writeFileSync(copy, ORIGINAL);
  });

  it("says that the kit has a newer one, and only when it is asked", () => {
    publish(ORIGINAL.replace("info", "style"));
    expect(run(app).status).toBe(0);
    says(run(app, "--kit=../coding-kit"), 1, "changed since");
  });

  it("fails after a new record until the copy is the new one", () => {
    expect(run(app, "--kit=../coding-kit", "--record").status).toBe(1);
    writeFileSync(copy, ORIGINAL.replace("info", "style"));
    expect(run(app, "--kit=../coding-kit").status).toBe(0);
  });

  it("says that the kit no longer has the file", () => {
    git(kit, "rm", "-qf", "kits/docker/.hadolint.yaml");
    git(kit, "commit", "-qm", "chore: remove");
    says(run(app, "--kit=../coding-kit"), 1, "no longer");
    expect(run(app, "--kit=../coding-kit", "--record").status).toBe(2);
  });

  it("refuses --record without the kit, and an option that it doesn't know", () => {
    says(run(app, "--record"), 2, "--kit");
    expect(run(app, "--fix").status).toBe(2);
  });
});

describe("the script, with a file that is no plain file of the project", () => {
  const app = join(root, "links");
  const sha256 = hash(ORIGINAL);
  mkdirSync(join(app, "folder"), { recursive: true });
  mkdirSync(join(root, "elsewhere"));
  writeFileSync(join(root, "elsewhere/secret.txt"), ORIGINAL);
  writeFileSync(join(app, "plain.yaml"), ORIGINAL);
  symlinkSync("../elsewhere/secret.txt", join(app, "out.yaml"));
  symlinkSync("plain.yaml", join(app, "in.yaml"));
  symlinkSync("nowhere", join(app, "broken.yaml"));
  symlinkSync("../elsewhere", join(app, "linked"));
  symlinkSync("folder", join(app, "alias"));
  execFileSync("mkfifo", [join(app, "pipe")]);
  writeFileSync(join(app, "folder/plain.yaml"), ORIGINAL);

  const check = (file: string): ReturnType<typeof run> => {
    const files = { [file]: { from: "kits/docker/.hadolint.yaml", sha256 } };
    writeFileSync(join(app, ".coding-kit.json"), JSON.stringify({ commit: COMMIT, files }));
    return run(app);
  };

  it.each([
    ["a link out of the project", "out.yaml", "out.yaml is no regular file"],
    ["a link to another copy", "in.yaml", "in.yaml is no regular file"],
    ["a link to nothing", "broken.yaml", "broken.yaml is no regular file"],
    ["a folder", "folder", "folder is no regular file"],
    ["a pipe, which nobody writes to", "pipe", "pipe is no regular file"],
    ["a file in a folder that is a link out", "linked/secret.txt", "linked/secret.txt is outside"],
  ])("refuses %s", (_, file, text) => {
    const res = check(file);
    expect(res.text).toContain(text);
    expect(res.status).toBe(2);
  });

  it("reads a file in a folder that is a link inside the project", () => {
    expect(check("alias/plain.yaml").status).toBe(0);
    expect(check("folder/plain.yaml").status).toBe(0);
  });

  it("reports a file in a folder that is gone", () => {
    const res = check("gone/plain.yaml");
    expect(res.text).toContain("is gone");
    expect(res.status).toBe(1);
  });
});

describe("the script, with a --kit that is no kit", () => {
  const app = join(root, "own");
  const path = join(app, ".coding-kit.json");
  const source = JSON.stringify({ files: { ".hadolint.yaml": { from: ".hadolint.yaml" } } });
  mkdirSync(join(app, "vendor/coding-kit/kits/docker"), { recursive: true });
  git(app, "init", "-q");
  writeFileSync(join(app, ".hadolint.yaml"), ORIGINAL);
  writeFileSync(join(app, "vendor/coding-kit/kits/docker/.hadolint.yaml"), ORIGINAL);
  writeFileSync(path, source);
  git(app, "add", ".");
  git(app, "commit", "-qm", "chore: start");

  it.each(["", " ", ".", "vendor/coding-kit"])("refuses %j, and leaves the manifest as it was", (kit) => {
    expect(run(app, `--kit=${kit}`, "--record").status).toBe(2);
    says(run(app, `--kit=${kit}`, "--record"), 2, "--kit");
    expect(readFileSync(path, "utf8")).toBe(source);
  });

  it("takes a kit inside the project that is a repository of its own", () => {
    const kit = join(app, "vendor/coding-kit");
    git(kit, "init", "-q");
    git(kit, "add", ".");
    git(kit, "commit", "-qm", "chore: publish");
    writeFileSync(path, source.replace('"from":"', '"from":"kits/docker/'));
    expect(run(app, "--kit=vendor/coding-kit", "--record").status).toBe(0);
  });

  it("refuses a folder of the kit as the original", () => {
    const wrong = source.replace('"from":".hadolint.yaml"', '"from":"kits/docker"');
    writeFileSync(path, wrong);
    says(run(app, "--kit=vendor/coding-kit", "--record"), 2, "no file kits/docker");
    expect(readFileSync(path, "utf8")).toBe(wrong);
  });
});
