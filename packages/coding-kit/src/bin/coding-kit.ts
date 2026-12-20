#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { prebuildZodParsers } from "../zod/prebuild.ts";

const USAGE = "usage: coding-kit zod-prebuild <schemas-module> --out <file>.zod.gen.js [--check]";
const OUT_SUFFIX = ".zod.gen.js";

function fail(message: string, code: number): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function importPath(fromFile: string, toFile: string): string {
  const relative = path.relative(path.dirname(fromFile), toFile).split(path.sep).join("/");
  return relative.startsWith("../") ? relative : `./${relative}`;
}

async function zodPrebuild(args: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { out: { type: "string" }, check: { type: "boolean", default: false } },
  });
  const [schemasArg, ...extra] = positionals;
  if (schemasArg === undefined || extra.length > 0 || values.out === undefined) fail(USAGE, 2);
  if (!values.out.endsWith(OUT_SUFFIX)) {
    fail(
      `--out must end with ${OUT_SUFFIX}, so the kit's lint and format configs skip the generated file.\n${USAGE}`,
      2,
    );
  }
  const schemasFile = path.resolve(schemasArg);
  const jsFile = path.resolve(values.out);
  const dtsFile = `${jsFile.slice(0, -".js".length)}.d.ts`;
  if (!existsSync(schemasFile)) fail(`${schemasArg} does not exist.\n${USAGE}`, 2);

  const schemas: unknown = await import(pathToFileURL(schemasFile).href);
  if (typeof schemas !== "object" || schemas === null) fail(`${schemasArg} did not load as a module.`, 2);
  const result = prebuildZodParsers(schemas, { schemasImport: importPath(jsFile, schemasFile) });
  const files = [
    [jsFile, result.js],
    [dtsFile, result.dts],
  ] as const;

  if (values.check) {
    const stale = files.filter(([file, text]) => !existsSync(file) || readFileSync(file, "utf8") !== text);
    if (stale.length > 0) {
      const names = stale.map(([file]) => path.relative(process.cwd(), file)).join(", ");
      fail(`Out of date: ${names}. Run coding-kit zod-prebuild ${schemasArg} --out ${values.out}`, 1);
    }
    process.stdout.write(`${path.relative(process.cwd(), jsFile)} is up to date.\n`);
    return;
  }

  for (const [file, text] of files) writeFileSync(file, text);
  const kept = result.skipped.map((s) => `\n  ${s.name}: ${s.reason}`).join("");
  process.stdout.write(
    `Prebuilt ${String(result.built.length)} parsers into ${path.relative(process.cwd(), jsFile)}.${kept.length > 0 ? `\nKept zod's parser for:${kept}` : ""}\n`,
  );
}

const [command, ...rest] = process.argv.slice(2);
if (command === "zod-prebuild") await zodPrebuild(rest);
else fail(USAGE, 2);
