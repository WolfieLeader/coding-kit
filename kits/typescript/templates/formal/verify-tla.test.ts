import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  changedFilesSince,
  ensureTlaJar,
  specsToRun,
  evaluateTlaTsOutput,
  findTlaSpecs,
  resolveTlcCommand,
  runTlcSpec,
} from "./verify-tla.ts";

describe("verify-tla", () => {
  it("discovers both .tla and .tla.ts specs in sorted order", () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-tla-"));
    try {
      writeFileSync(join(dir, "z.tla"), "");
      writeFileSync(join(dir, "a.tla.ts"), "");
      writeFileSync(join(dir, "ignore.ts"), "");
      expect(findTlaSpecs(dir).map((p) => p.split("/").pop())).toStrictEqual(["a.tla.ts", "z.tla"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails tla-ts runs when any exported function is skipped despite exit code 0", () => {
    expect(evaluateTlaTsOutput(0, "Checked 42 distinct states. No errors.")).toStrictEqual({
      ok: true,
      output: "Checked 42 distinct states. No errors.",
    });

    const skipped = evaluateTlaTsOutput(0, "tla-ts calls no async functions: skipping handleWebhook");
    expect(skipped.ok).toBe(false);
    expect(skipped.output).toContain("skipped one or more exported functions");

    expect(evaluateTlaTsOutput(1, "Invariant Safety violated").ok).toBe(false);
  });

  it("refuses checking a .tla.ts file when only Java TLC is configured", () => {
    const res = runTlcSpec({ kind: "tlc", program: "tlc", baseArgs: [] }, "/tmp/model.tla.ts");
    expect(res.ok).toBe(false);
    expect(res.output).toContain("tla-ts");
  });

  // Each of these starts tla-ts once or twice, which takes seconds on a busy machine.
  describe("with tla-ts", { timeout: 30_000 }, () => {
    const formalDir = dirname(fileURLToPath(import.meta.url));

    /** Checks `source` as a spec of its own. */
    function check(source: string): { readonly ok: boolean; readonly output: string } {
      const tlc = resolveTlcCommand();
      if (tlc?.kind !== "tla-ts") throw new Error("tla-ts is not installed");
      const dir = mkdtempSync(join(tmpdir(), "coding-kit-tla-spec-"));
      try {
        writeFileSync(join(dir, "spec.tla.ts"), source);
        return runTlcSpec(tlc, join(dir, "spec.tla.ts"));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it.each(["lease-lock.tla.ts", "idempotent-queue.tla.ts"])("finds nothing wrong in %s", (spec) => {
      const result = check(readFileSync(join(formalDir, spec), "utf8"));
      expect(result.ok, result.output).toBe(true);
    });

    it("catches a planted invariant violation", () => {
      const result = check(
        [
          "let completed = 0;",
          "export const finish = () => { completed += 1; };",
          "export const atMostOnce = () => completed <= 1;",
          "",
        ].join("\n"),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/violated|atMostOnce/i);
    });

    // Every guard is held by an invariant that can fail: without the guard, the check does.
    it.each([
      {
        guard: "the fence",
        spec: "lease-lock.tla.ts",
        from: "if (tok < storageMaxToken) {",
        to: "if (false && tok < storageMaxToken) {",
      },
      {
        guard: "the provider's idempotency key",
        spec: "idempotent-queue.tla.ts",
        from: "if (!providerChargedForJobKey) {",
        to: "if (true || !providerChargedForJobKey) {",
      },
      {
        guard: "the token check in release",
        spec: "idempotent-queue.tla.ts",
        from: 'if (storeStatus === "leased" && storeToken === tok) {',
        to: 'if (storeStatus === "leased") {',
      },
      {
        guard: "the token check in commit",
        spec: "idempotent-queue.tla.ts",
        from: 'if (storeStatus === "leased" && !leaseExpired && storeToken === tok) {',
        to: 'if (storeStatus === "leased" && !leaseExpired) {',
      },
      {
        guard: "the stop after completion",
        spec: "idempotent-queue.tla.ts",
        from: 'if (storeStatus === "completed") return;',
        to: "",
      },
    ])("fails $spec without $guard", ({ spec, from, to }) => {
      const source = readFileSync(join(formalDir, spec), "utf8");
      expect(source).toContain(from);
      expect(check(source.replace(from, to)).ok).toBe(false);
    });
  });
});

describe("Java models", () => {
  it("selects both sides of renames and untracked models, falling back on Git errors", () => {
    const dir = mkdtempSync(join(tmpdir(), "models-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: dir,
        stdio: "pipe",
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.com",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.com",
        },
      });
    try {
      git("init", "-q", "-b", "main");
      for (const file of ["Orders.tla", "Users.tla", "Other.tla"]) writeFileSync(join(dir, file), "");
      writeFileSync(join(dir, "Orders.cfg"), "SPECIFICATION Spec");
      git("add", ".");
      git("commit", "-qm", "test: base");
      git("mv", "Orders.cfg", "Users.cfg");
      writeFileSync(join(dir, "Accounts.tla.ts"), "");
      const specs = ["Orders.tla", "Users.tla", "Accounts.tla.ts", "Other.tla"].map((file) => join(dir, file));
      expect(specsToRun(specs, changedFilesSince("main", dir))).toStrictEqual(specs.slice(0, 3));
      expect(changedFilesSince("missing", dir)).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Git prints a changed path from the top folder, and an untracked one from the folder that it runs in.
  it("finds a changed model from a subfolder of the repository", () => {
    const top = mkdtempSync(join(tmpdir(), "models-"));
    const dir = join(top, "packages/formal");
    const script = join(top, "scripts/verify-tla.ts");
    const git = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: dir,
        stdio: "pipe",
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.com",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.com",
        },
      });
    const checked = (cwd: string, folder: string) => {
      const env = { ...process.env, VERIFY_TLA_BASE: "main" };
      const { stdout } = spawnSync(process.execPath, [script, `--dir=${folder}`], { cwd, encoding: "utf8", env });
      return stdout.match(/\w+\.tla$/gm);
    };
    try {
      for (const folder of [dir, dirname(script), join(top, "node_modules/.bin")])
        mkdirSync(folder, { recursive: true });
      for (const file of ["Orders.tla", "Orders.cfg", "Users.tla", "Users.cfg"]) writeFileSync(join(dir, file), "");
      writeFileSync(script, readFileSync(join(import.meta.dirname, "verify-tla.ts")));
      writeFileSync(join(top, "node_modules/.bin/tla"), "#!/bin/sh\n", { mode: 0o755 });
      git("init", "-q", "-b", "main", top);
      git("add", ".", "../../scripts");
      git("commit", "-qm", "test: base");
      expect(checked(dir, ".")).toBeNull();

      writeFileSync(join(dir, "Orders.tla"), "changed");
      expect(changedFilesSince("main", dir)).toStrictEqual([join(dir, "Orders.tla")]);
      expect(checked(dir, ".")).toStrictEqual(["Orders.tla"]);
      expect(checked(top, "packages/formal")).toStrictEqual(["Orders.tla"]);
      expect(checked(tmpdir(), dir)).toStrictEqual(["Orders.tla"]);

      // The script itself is in another folder than the models.
      writeFileSync(script, `${readFileSync(script, "utf8")}\n`);
      expect(checked(dir, ".")).toStrictEqual(["Orders.tla", "Users.tla"]);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });

  it("runs the models that use a changed module, and all of them for a file that is no model", () => {
    const dir = mkdtempSync(join(tmpdir(), "model-"));
    try {
      const files = {
        "Alone.tla": "EXTENDS Naturals",
        "Alone.cfg": "",
        "Base.tla": "EXTENDS Naturals",
        "Base.cfg": "",
        "Lists.tla": "",
        "Orders.tla": "EXTENDS Naturals,\n  Base",
        "Orders.cfg": "",
        "Queue.tla": "L == INSTANCE Lists WITH n <- 1",
        "Queue.cfg": "",
        "Retry.tla.ts": "",
        "Send.tla.ts": 'import { retry } from "./Retry.tla.ts";',
      };
      for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
      const specs = findTlaSpecs(dir);
      const runs = (...names: string[]) =>
        specsToRun(
          specs,
          names.map((name) => join(dir, name)),
        ).map((spec) => basename(spec));

      // A module that a model takes in is no model of its own, so it needs no config.
      const all = ["Alone.tla", "Base.tla", "Orders.tla", "Queue.tla", "Retry.tla.ts", "Send.tla.ts"];
      expect(specs.map((spec) => basename(spec))).toStrictEqual(all);
      expect(runs("Alone.tla")).toStrictEqual(["Alone.tla"]);
      // Its config says how to check it alone, and changes nothing for whoever extends it.
      expect(runs("Base.cfg")).toStrictEqual(["Base.tla"]);
      for (const file of ["Base.tla", "Lists.tla", "Retry.tla.ts", "helper.ts", "Gone.tla"]) {
        expect({ file, runs: runs(file) }).toStrictEqual({ file, runs: all });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("walks transitive EXTENDS and INSTANCE dependencies through helper-only modules", () => {
    const dir = mkdtempSync(join(tmpdir(), "model-transitive-"));
    try {
      const files = {
        "Alone.tla": "EXTENDS Naturals",
        "Alone.cfg": "",
        "Base.tla": "EXTENDS Naturals",
        "Base.cfg": "",
        "Lists.tla": "EXTENDS Base",
        "Queue.tla": "L == INSTANCE Lists WITH n <- 1",
        "Queue.cfg": "",
      };
      for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
      const specs = findTlaSpecs(dir);
      const all = ["Alone.tla", "Base.tla", "Queue.tla"];
      expect(specs.map((spec) => basename(spec))).toStrictEqual(all);
      expect(specsToRun(specs, [join(dir, "Base.tla")]).map((spec) => basename(spec))).toStrictEqual(all);
      expect(specsToRun(specs, [join(dir, "Base.cfg")]).map((spec) => basename(spec))).toStrictEqual(["Base.tla"]);
      expect(specsToRun(specs, [join(dir, "Alone.tla")]).map((spec) => basename(spec))).toStrictEqual(["Alone.tla"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("validates cached bytes, repairs corruption and rejects a mismatched download", async () => {
    const dir = mkdtempSync(join(tmpdir(), "model-"));
    try {
      const path = join(dir, "cache/tools.jar");
      const pin = {
        url: "https://example.com/tools.jar",
        sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      };
      let calls = 0;
      const download = async () => new Response(++calls === 1 ? "abc" : "bad");
      expect(await ensureTlaJar(pin, path, download)).toBe(path);
      expect(await ensureTlaJar(pin, path, download)).toBe(path);
      expect(calls).toBe(1);
      writeFileSync(path, "corrupt");
      await expect(ensureTlaJar(pin, path, download)).rejects.toThrow(/checksum/i);
      expect(readFileSync(path, "utf8")).toBe("corrupt");
      await ensureTlaJar(pin, path, async () => new Response("abc"));
      expect(readFileSync(path, "utf8")).toBe("abc");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs every matching config and rejects orphans before selection", () => {
    const dir = mkdtempSync(join(tmpdir(), "model-"));
    try {
      for (const file of ["Order.tla", "Order.small.cfg", "Order.large.cfg", "Other.tla.ts"])
        writeFileSync(join(dir, file), "");
      const specs = findTlaSpecs(dir);
      const model = join(dir, "Order.tla");
      expect(specsToRun(specs, [join(dir, "Order.large.cfg")])).toStrictEqual([model]);
      expect(specsToRun(specs, [join(dir, "Other.tla.ts")])).toStrictEqual([join(dir, "Other.tla.ts")]);
      expect(specsToRun(specs, ["README.md"])).toStrictEqual([]);
      expect(specsToRun(specs, ["scripts/verify-tla.ts"])).toStrictEqual(specs);
      expect(specsToRun(specs, undefined)).toStrictEqual(specs);
      const result = runTlcSpec(
        { kind: "tlc", program: "sh", baseArgs: ["-c", 'echo "$@"; case "$*" in *large.cfg*) exit 1;; esac', "_"] },
        model,
      );
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/Order.large.cfg[\s\S]*Order.small.cfg/);
      writeFileSync(join(dir, "Unknown.cfg"), "");
      expect(() => findTlaSpecs(dir)).toThrow("Unknown.cfg");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
