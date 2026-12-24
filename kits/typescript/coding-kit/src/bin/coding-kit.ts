#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

interface Generated {
  readonly js: string;
  readonly dts: string;
  /** What the command prints after writing the files to `jsFile`. */
  readonly report: (jsFile: string) => string;
}

interface Command {
  /** The output name the kit's lint and format configs ignore. */
  readonly suffix: string;
  /** Imports the generator on use, so each command needs only its own peer installed. */
  readonly generate: (schemas: object, schemasImport: string) => Promise<Generated>;
}

const COMMANDS: Readonly<Record<string, Command>> = {
  "zod-prebuild": {
    suffix: ".zod.gen.js",
    async generate(schemas, schemasImport) {
      const { prebuildZodParsers } = await import("../zod/prebuild.ts");
      const result = prebuildZodParsers(schemas, { schemasImport });
      const kept = result.skipped.map((s) => `\n  ${s.name}: ${s.reason}`).join("");
      return {
        js: result.js,
        dts: result.dts,
        report: (jsFile) =>
          `Prebuilt ${String(result.built.length)} parsers into ${jsFile}.${kept.length > 0 ? `\nKept zod's parser for:${kept}` : ""}`,
      };
    },
  },
  "effect-prebuild": {
    suffix: ".effect.gen.js",
    async generate(schemas, schemasImport) {
      const { prebuildEffectDecoders } = await import("../effect/prebuild.ts");
      const result = prebuildEffectDecoders(schemas, { schemasImport });
      return {
        js: result.js,
        dts: result.dts,
        report: (jsFile) => `Prebuilt the decoders of ${String(result.schemas.length)} schemas into ${jsFile}.`,
      };
    },
  },
};

const USAGE = Object.entries(COMMANDS)
  .map(([name, { suffix }]) => `usage: coding-kit ${name} <schemas-module> --out <file>${suffix} [--check]`)
  .join("\n");

function fail(message: string, code: number): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function importPath(fromFile: string, toFile: string): string {
  const relative = path.relative(path.dirname(fromFile), toFile).split(path.sep).join("/");
  return relative.startsWith("../") ? relative : `./${relative}`;
}

function readArgs(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { out: { type: "string" }, check: { type: "boolean", default: false } },
    });
  } catch (err: unknown) {
    return fail(`${err instanceof Error ? err.message : String(err)}\n${USAGE}`, 2);
  }
}

async function prebuild(name: string, command: Command, args: readonly string[]): Promise<void> {
  const { values, positionals } = readArgs(args);
  const [schemasArg, ...extra] = positionals;
  if (schemasArg === undefined || extra.length > 0 || values.out === undefined) fail(USAGE, 2);
  if (!values.out.endsWith(command.suffix)) {
    fail(
      `--out must end with ${command.suffix}, so the kit's lint and format configs skip the generated file.\n${USAGE}`,
      2,
    );
  }
  const schemasFile = path.resolve(schemasArg);
  const jsFile = path.resolve(values.out);
  const dtsFile = `${jsFile.slice(0, -".js".length)}.d.ts`;
  if (!existsSync(schemasFile)) fail(`${schemasArg} does not exist.\n${USAGE}`, 2);

  const schemas: unknown = await import(pathToFileURL(schemasFile).href);
  if (typeof schemas !== "object" || schemas === null) fail(`${schemasArg} did not load as a module.`, 2);
  const result = await command.generate(schemas, importPath(jsFile, schemasFile));
  const files = [
    [jsFile, result.js],
    [dtsFile, result.dts],
  ] as const;

  if (values.check) {
    const stale = files.filter(([file, text]) => !existsSync(file) || readFileSync(file, "utf8") !== text);
    if (stale.length > 0) {
      const names = stale.map(([file]) => path.relative(process.cwd(), file)).join(", ");
      fail(`Out of date: ${names}. Run coding-kit ${name} ${schemasArg} --out ${values.out}`, 1);
    }
    process.stdout.write(`${path.relative(process.cwd(), jsFile)} is up to date.\n`);
    return;
  }

  mkdirSync(path.dirname(jsFile), { recursive: true });
  for (const [file, text] of files) writeFileSync(file, text);
  process.stdout.write(`${result.report(path.relative(process.cwd(), jsFile))}\n`);
}

const [name, ...rest] = process.argv.slice(2);
const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
if (name === undefined || command === undefined) fail(USAGE, 2);
await prebuild(name, command, rest);
