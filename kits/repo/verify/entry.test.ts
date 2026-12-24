import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

const HERE = import.meta.dirname;
const TEMPLATES = path.join(HERE, "../../typescript/templates");
/** The scripts that a project runs by themselves. `suite-lock.ts` is a library. */
const SCRIPTS = [
  ...readdirSync(HERE)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && file !== "suite-lock.ts")
    .map((file) => path.join(HERE, file)),
  path.join(TEMPLATES, "verification/verify-cli.ts"),
  path.join(TEMPLATES, "formal/verify-tla.ts"),
];

const root = realpathSync(mkdtempSync(path.join(tmpdir(), "coding-kit-entry-")));
const project = path.join(root, "my app");
const link = path.join(root, "link");
mkdirSync(path.join(project, "scripts"), { recursive: true });
symlinkSync(project, link);
cpSync(path.join(HERE, "suite-lock.ts"), path.join(project, "scripts/suite-lock.ts"));
for (const script of SCRIPTS) cpSync(script, path.join(project, "scripts", path.basename(script)));

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

// A script that doesn't know that it was started checks nothing and exits 0. This folder is no
// repository and has no package, so each script that starts has something to say.
describe.each([
  ["a folder with a space in its name", project],
  ["a symbolic link", link],
])("in %s", (_, folder) => {
  it.each(SCRIPTS.map((script) => path.basename(script)))("%s runs", (script) => {
    const res = spawnSync(process.execPath, [path.join(folder, "scripts", script)], {
      cwd: folder,
      encoding: "utf8",
      env: { PATH: process.env["PATH"], HOME: root, CI: "1" },
    });
    expect({ script, isSilent: res.status === 0 && `${res.stdout}${res.stderr}` === "" }).toStrictEqual({
      script,
      isSilent: false,
    });
  });
});
