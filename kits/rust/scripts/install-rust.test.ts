import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const BINARIES = ["rustc", "cargo", "cargo-clippy", "clippy-driver", "rustfmt", "cargo-fmt", "rustdoc"];
const source = readFileSync(join(import.meta.dirname, "install-rust.sh"), "utf8");
const release = `rust-${/^version=(.+)$/m.exec(source)?.[1] ?? ""}`;

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "install-rust-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs the script with a small archive in place of Rust's, whose tools print their own name. */
function install(prefix: string, mv = ""): { readonly status: number | null; readonly said: string } {
  const bin = join(dir, "path");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "uname"), "#!/bin/sh\necho Linux x86_64\n", { mode: 0o755 });
  const triple = "x86_64-unknown-linux-gnu";
  const tree = join(dir, "tree", `${release}-${triple}`);
  mkdirSync(tree, { recursive: true });
  const installer = `#!/bin/sh
for arg; do case $arg in --prefix=*) to=\${arg#--prefix=} ;; esac; done
mkdir -p "$to/bin"
for name in ${BINARIES.join(" ")}; do
  printf '#!/bin/sh\\necho %s\\n' "$name" >"$to/bin/$name"
  chmod +x "$to/bin/$name"
done
`;
  writeFileSync(join(tree, "install.sh"), installer);
  const archive = join(dir, "rust.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", join(dir, "tree"), `${release}-${triple}`]);
  const sum = createHash("sha256").update(readFileSync(archive)).digest("hex");
  const script = join(dir, "install-rust.sh");
  writeFileSync(script, source.replaceAll(/sum=[0-9a-f]{64}/g, `sum=${sum}`));
  const curl = `#!/bin/sh\nwhile [ "$1" != --output ]; do shift; done\necho download >>"${dir}/downloads"\ncp "${archive}" "$2"\n`;
  writeFileSync(join(bin, "curl"), curl, { mode: 0o755 });
  if (mv !== "") writeFileSync(join(bin, "mv"), `#!/bin/sh\n${mv}\nexec /bin/mv "$@"\n`, { mode: 0o755 });
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, PREFIX: prefix };
  const { status, stdout, stderr } = spawnSync("sh", [script], { cwd: dir, encoding: "utf8", env });
  return { status, said: `${stdout}${stderr}` };
}

const downloads = (): number =>
  existsSync(join(dir, "downloads")) ? readFileSync(join(dir, "downloads"), "utf8").trim().split("\n").length : 0;
const says = (tool: string): string => execFileSync(tool, { encoding: "utf8" }).trim();

describe("install-rust.sh", () => {
  it.each([
    ["an absolute folder", (): string => join(dir, "local")],
    ["a relative one", (): string => "local"],
    // sha256sum and shasum put a backslash before the hash of a file that has one in its path.
    ["one with a backslash in its name", (): string => join(dir, String.raw`lo\cal`)],
  ])("installs every tool into %s once", (_, folder) => {
    const prefix = folder();
    for (const _run of [1, 2]) expect(install(prefix)).toStrictEqual({ status: 0, said: "rustc\ncargo\n" });
    const bin = prefix.startsWith("/") ? join(prefix, "bin") : join(dir, prefix, "bin");
    expect(BINARIES.map((name) => says(join(bin, name)))).toStrictEqual(BINARIES);
    expect(downloads()).toBe(1);
  });

  // People keep ~/.local/bin in a folder with their other settings.
  it("links the tools into a bin folder that is a link itself", () => {
    const [prefix, elsewhere] = [join(dir, "local"), join(dir, "settings/deep/bin")];
    mkdirSync(prefix);
    mkdirSync(elsewhere, { recursive: true });
    symlinkSync(elsewhere, join(prefix, "bin"));
    expect(install(prefix)).toStrictEqual({ status: 0, said: "rustc\ncargo\n" });
    expect(says(join(elsewhere, "rustfmt"))).toBe("rustfmt");
  });

  it.each(["rustc", "cargo", "cargo-clippy", "rustfmt"])("installs again when %s is missing", (name) => {
    const prefix = join(dir, "local");
    install(prefix);
    rmSync(join(prefix, release, "bin", name));
    expect(install(prefix).status).toBe(0);
    expect(says(join(prefix, "bin", name))).toBe(name);
    expect(readdirSync(prefix).toSorted()).toStrictEqual(["bin", release]);
  });

  // mv puts a folder inside one that is there already.
  it("leaves one copy when another run installs the same release at that moment", () => {
    const prefix = join(dir, "local");
    const target = join(prefix, release);
    const other = `mkdir -p "${target}/bin"; for name in ${BINARIES.join(" ")}; do printf '#!/bin/sh\\n' >"${target}/bin/$name"; chmod +x "${target}/bin/$name"; done`;
    expect(install(prefix, other).status).toBe(0);
    expect(readdirSync(target)).toStrictEqual(["bin"]);
    expect(readdirSync(prefix).toSorted()).toStrictEqual(["bin", release]);
  });

  it("refuses an archive with another hash", () => {
    const prefix = join(dir, "local");
    const pinned = join(import.meta.dirname, "install-rust.sh");
    install(prefix);
    rmSync(prefix, { recursive: true });
    const env = { PATH: `${join(dir, "path")}:/usr/bin:/bin`, HOME: dir, PREFIX: prefix };
    const { status, stderr } = spawnSync("sh", [pinned], { encoding: "utf8", env });
    expect(stderr).toContain("does not match its pinned sha256");
    expect(status).toBe(1);
    expect(readdirSync(prefix)).toStrictEqual(["bin"]);
  });
});
