#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { formatPrStats, PR_STATS_USAGE, readPrStatsArgs } from "./pr-stats.ts";
import { ratchetDiff, ratchetUsage } from "./ratchet-diff.ts";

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
  readonly generate: (schemas: object, schemasImport: string, assertOnly: boolean) => Promise<Generated>;
  /** Whether it takes `--assert-only`. */
  readonly canAssertOnly?: true;
}

const COMMANDS: Readonly<Record<string, Command>> = {
  "zod-prebuild": {
    suffix: ".zod.gen.js",
    canAssertOnly: true,
    async generate(schemas, schemasImport, assertOnly) {
      const { prebuildZodParsers } = await import("../zod/prebuild.ts");
      const result = prebuildZodParsers(schemas, { schemasImport, assertOnly });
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

const RATCHET = "coding-kit ratchet-diff";

const USAGE = [
  ...Object.entries(COMMANDS).map(([name, { suffix, canAssertOnly }]) => {
    const flags = canAssertOnly === true ? "[--assert-only] [--check]" : "[--check]";
    return `usage: coding-kit ${name} <schemas-module> --out <file>${suffix} ${flags}`;
  }),
  PR_STATS_USAGE,
  ratchetUsage(RATCHET),
].join("\n");

function fail(message: string, code: number): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function importPath(fromFile: string, toFile: string): string {
  const relative = path.relative(path.dirname(fromFile), toFile).split(path.sep).join("/");
  return relative.startsWith("../") ? relative : `./${relative}`;
}

/** The package that an import did not find, without the subpath: `zod` for `zod/mini`. */
const MISSING_PACKAGE = /^Cannot find (?:package|module) '((?:@[\w.-]+\/)?[\w-][\w.-]*)(?:\/[^']*)?'/;

/** A file and a line: alone on the first line, as Node starts what it can't compile, or in a frame of the stack. */
const PLACE = /^(?:(file:\/\/.+|\/.+|[A-Za-z]:\\.+):(\d+)| {4}at (?:.+ \()?(file:\/\/.+?):(\d+):\d+\)?)$/m;

function placeIn(stack: string): string | undefined {
  const [, file, line, frameFile, frameLine] = PLACE.exec(stack) ?? [];
  const found = file ?? frameFile;
  if (found === undefined) return undefined;
  const onDisk = found.startsWith("file://") ? fileURLToPath(found) : found;
  return `${path.relative(process.cwd(), onDisk)}:${line ?? frameLine ?? ""}`;
}

/** Where an import went wrong, such as `sub/ids.mjs:3`: the message alone doesn't say which file it is about. */
function placeOf(err: unknown, url: string): string | undefined {
  if (!(err instanceof Error)) return undefined;
  const place = placeIn(err.stack ?? "");
  if (place !== undefined || !(err instanceof SyntaxError)) return place;
  // Node tells the place of a syntax error in JavaScript only when nothing catches it. Nothing in the file ran yet.
  const script = "await import(process.argv[1]);";
  const args = [...process.execArgv, "--input-type=module", "--eval", script, url];
  return placeIn(spawnSync(process.execPath, args, { encoding: "utf8" }).stderr);
}

/** Ends with 2: 1 is only for files that are out of date. */
function failToLoad(name: string, schemasArg: string, err: unknown, place?: string): never {
  const message = err instanceof Error ? err.message : String(err);
  const missing = MISSING_PACKAGE.exec(message)?.[1];
  if (missing !== undefined) fail(`coding-kit ${name} needs the package "${missing}", which is not installed.`, 2);
  return fail(`coding-kit ${name} can't use ${schemasArg}: ${message}${place === undefined ? "" : ` (${place})`}`, 2);
}

function help(): never {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}

function readArgs(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        out: { type: "string" },
        "assert-only": { type: "boolean", default: false },
        check: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (err: unknown) {
    return fail(`${err instanceof Error ? err.message : String(err)}\n${USAGE}`, 2);
  }
}

async function prebuild(name: string, command: Command, args: readonly string[]): Promise<void> {
  const { values, positionals } = readArgs(args);
  if (values.help) help();
  const [schemasArg, ...extra] = positionals;
  if (schemasArg === undefined || extra.length > 0 || values.out === undefined) fail(USAGE, 2);
  const isAssertOnly = values["assert-only"];
  if (isAssertOnly && command.canAssertOnly !== true) fail(`${name} has no --assert-only.\n${USAGE}`, 2);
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

  const schemasUrl = pathToFileURL(schemasFile).href;
  let schemas: unknown;
  try {
    schemas = await import(schemasUrl);
  } catch (err: unknown) {
    return failToLoad(name, schemasArg, err, placeOf(err, schemasUrl));
  }
  if (typeof schemas !== "object" || schemas === null) fail(`${schemasArg} did not load as a module.`, 2);

  let result: Generated;
  try {
    result = await command.generate(schemas, importPath(jsFile, schemasFile), isAssertOnly);
  } catch (err: unknown) {
    return failToLoad(name, schemasArg, err);
  }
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

function ratchet(args: readonly string[]): void {
  const { code, stdout, stderr } = ratchetDiff(RATCHET, args, { cwd: process.cwd(), env: process.env });
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  // An exit here could cut off a long answer on its way through a pipe.
  process.exitCode = code;
}

function readStatsArgs(args: readonly string[]) {
  try {
    return readPrStatsArgs(args);
  } catch (err: unknown) {
    return fail(`${err instanceof Error ? err.message : String(err)}\n${USAGE}`, 2);
  }
}

function prStats(args: readonly string[]): void {
  const { base, help: isHelp, ...options } = readStatsArgs(args);
  if (isHelp) help();
  // After `--end-of-options`, a base that starts with a dash is no option of git.
  const diff = ["diff", "--numstat", "--find-renames", "--end-of-options", `${base}...HEAD`, "--"];
  try {
    const numstat = execFileSync("git", ["-c", "core.quotePath=false", ...diff], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    process.stdout.write(`${formatPrStats(numstat, options)}\n`);
  } catch (err: unknown) {
    fail(`coding-kit pr-stats can't compare with ${base}: ${err instanceof Error ? err.message : String(err)}`, 2);
  }
}

const [name, ...rest] = process.argv.slice(2);
if (name === "--help" || name === "-h") help();
if (name === "ratchet-diff") {
  ratchet(rest);
} else if (name === "pr-stats") {
  prStats(rest);
} else {
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (name === undefined || command === undefined) fail(USAGE, 2);
  await prebuild(name, command, rest);
}
