import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

let temp = "";

function script(path: string, body: string): void {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

/** Packs a release that holds each of `bins`, and returns its row of tools.tsv. */
function release(name: string, bins: readonly string[]): string {
  const src = join(temp, "src", name);
  for (const bin of bins) {
    mkdirSync(join(src, bin, ".."), { recursive: true });
    script(join(src, bin), `echo "${bin} runs"`);
  }
  const archive = join(temp, "releases", `${name}.tar.gz`);
  expect(spawnSync("tar", ["-czf", archive, "-C", src, "."]).status).toBe(0);
  const sum = createHash("sha256").update(readFileSync(archive)).digest("hex");
  return [name, "v1", "amd64", archive, sum, name].join("\t");
}

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), "ubuntu-sh-"));
  for (const dir of ["stubs", "releases", "tools", "home/dotfiles/local/bin", "home/.local"]) {
    mkdirSync(join(temp, dir), { recursive: true });
  }
  copyFileSync(join(import.meta.dirname, "ubuntu.sh"), join(temp, "tools/ubuntu.sh"));
  // An amd64 machine whose curl copies the release from this folder.
  script(join(temp, "stubs/uname"), "echo x86_64");
  script(
    join(temp, "stubs/curl"),
    'while [ "$#" -gt 1 ]; do [ "$1" = --output ] && out="$2"; shift; done\ncp "$1" "$out"',
  );
  script(join(temp, "stubs/sha256sum"), 'exec shasum -a 256 "$@"');
});

afterEach(() => {
  rmSync(temp, { recursive: true, force: true });
});

// Run by root, tar gives each file the owner that the archive names, and a user with that number could then change it.
it.each([
  "ubuntu.sh",
  "../../blood/scripts/install-blood.sh",
  "../../csharp/scripts/install-dotnet.sh",
  "../../kotlin/scripts/install-jdk-kotlin.sh",
  "../../rust/scripts/install-rust.sh",
  "../../swift/scripts/install-swift.sh",
])("%s unpacks files that belong to whoever runs it", (path) => {
  const unpacks = readFileSync(join(import.meta.dirname, path), "utf8").match(/\btar .*-x\w* .*$/gm);
  expect(unpacks).not.toBeNull();
  expect(unpacks?.filter((line) => !line.startsWith("tar --no-same-owner "))).toStrictEqual([]);
});

describe("ubuntu.sh", () => {
  it.each([
    ["an absolute PREFIX", (home: string) => join(home, ".local")],
    ["a relative PREFIX, which cd finds and prints through CDPATH", () => ".local"],
  ])("links go, gofmt and pnpm so that they run when bin is itself a link, with %s", (_, prefix) => {
    const home = join(temp, "home");
    symlinkSync(join(home, "dotfiles/local/bin"), join(home, ".local/bin"));
    const rows = [release("go", ["go/bin/go", "go/bin/gofmt"]), release("pnpm", ["pnpm"])];
    writeFileSync(join(temp, "tools/tools.tsv"), `${rows.join("\n")}\n`);

    const run = spawnSync("sh", [join(temp, "tools/ubuntu.sh")], {
      cwd: home,
      encoding: "utf8",
      env: {
        PATH: `${join(temp, "stubs")}:${process.env["PATH"] ?? ""}`,
        PREFIX: prefix(home),
        CDPATH: home,
        TMPDIR: temp,
      },
    });
    expect(run.status, run.stderr).toBe(0);

    for (const [bin, says] of [
      ["go", "go/bin/go runs"],
      ["gofmt", "go/bin/gofmt runs"],
      ["pnpm", "pnpm runs"],
    ] as const) {
      expect(spawnSync(join(home, ".local/bin", bin), { encoding: "utf8" }).stdout, bin).toBe(`${says}\n`);
    }
  });
});
