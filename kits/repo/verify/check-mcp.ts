import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs } from "node:util";

/**
 * An MCP server runs with the rights of whoever starts the agent, and `npx -y orders-mcp` runs whatever its author, or
 * whoever took the author's account, published last. This refuses a server in `.mcp.json` that names no exact version:
 *
 *     node scripts/check-mcp.ts                                 # .mcp.json, when there is one
 *     node scripts/check-mcp.ts .cursor/mcp.json .vscode/mcp.json
 *
 * It reads npx, npm exec, pnpm dlx, yarn dlx, bunx, uvx, uv run --with, pipx run, go run and docker or podman run, also
 * behind `cmd /c`, `env`, `sh -c "…"` and a `--`. A remote server needs https, unless it is on this computer.
 *
 * It downloads nothing. A pin says which version runs, not that it is a good one, and an npm or a Python package brings
 * dependencies of its own that no pin here holds. A container's tag can move too: only an `@sha256:` digest can't.
 */

export interface McpFinding {
  readonly server: string;
  readonly line: number;
  readonly message: string;
}

const LOCAL_RE = /^(?:\.{1,2}(?:[\\/]|$)|[\\/~]|file:)/;
const NPM_EXACT_RE = /^(?:@[^/@\s]+\/)?[^/@\s]+@[=v]?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/;
/** A repository, by its address or as owner/name. */
const NPM_GIT_RE = /^(?:git|https?:|[a-z]+:|[^@/\s]+\/)/;
const PYTHON_EXACT_RE = /^[\w.-]+(?:\[[^\]]*\])?(?:===?|@)v?\d[\w.!+-]*$/;

const isNpmPinned = (spec: string): boolean => {
  const name = spec.replace(/^.*@npm:/, "");
  return NPM_GIT_RE.test(name) ? /#[0-9a-f]{40}$/.test(name) : NPM_EXACT_RE.test(name);
};
const isPythonPinned = (spec: string): boolean =>
  spec.includes("://") ? /@[0-9a-f]{40}(?:#|$)/.test(spec) : PYTHON_EXACT_RE.test(spec);
/** Without a version, `go run` takes the one in go.mod. */
const isGoPinned = (spec: string): boolean => !spec.includes("@") || /@v\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(spec);
/** `:1.2.3`, a date or a commit. `:1`, `:1-alpine` and `:main` move as `:latest` does, and no tag is `:latest`. */
const FULL_TAG_RE =
  /^v?\d+\.\d+\.\d+|(?:^|\D)20\d{2}(-?)(?:0[1-9]|1[0-2])\1(?:0[1-9]|[12]\d|3[01])(?!\d)|(?:^|-)(?=[a-f]*\d)[0-9a-f]{7,40}$/;
const isImagePinned = (image: string): boolean =>
  /@sha256:[0-9a-f]{64}$/.test(image) || FULL_TAG_RE.test(/:([^:/]+)$/.exec(image)?.[1] ?? "latest");

interface Runner {
  /** The words after the command that make it run a package: `dlx` of `pnpm dlx`. */
  readonly words: readonly string[];
  /** Options that name the package, and make the first argument the command in it. */
  readonly from?: readonly string[];
  /** Options that name one more package. */
  readonly also?: readonly string[];
  /** Other options that take the next argument. */
  readonly values: readonly string[];
  /** With one of these it runs only what is installed. */
  readonly local?: readonly string[];
  /** The first argument is a command or a file, and no package. */
  readonly runsFile?: boolean;
  readonly isPinned: (spec: string) => boolean;
  readonly example: string;
}

const list = (options: string): readonly string[] => options.split(" ");

const NPM = { from: ["-p", "--package"], isPinned: isNpmPinned, example: "@1.2.3" };
const NPX = {
  ...NPM,
  values: list(
    "-c --call -w --workspace --registry --cache --prefix --userconfig --node-options --loglevel --script-shell --allow-scripts",
  ),
  local: ["--no", "--no-install"],
};
const DLX = {
  ...NPM,
  values: list(
    "--allow-build --cpu --os --libc --env-file -C --dir --registry -F --filter --loglevel --reporter " +
      "--store-dir --state-dir --npmrc-auth-file --workspace-concurrency --cwd --config",
  ),
};
// From `uvx --help` and `uv run --help` of uv 0.14.
const UV = {
  also: ["-w", "--with"],
  values: list(
    "--with-editable --with-requirements -c --constraints -b --build-constraints --overrides --env-file " +
      "--python-platform --torch-backend --index --default-index -i --index-url --extra-index-url -f --find-links " +
      "--index-strategy --keyring-provider -P --upgrade-package --upgrade-group --resolution --prerelease " +
      "--prerelease-package --fork-strategy --exclude-newer --exclude-newer-package --no-sources-package " +
      "--reinstall-package --link-mode -C --config-setting --config-settings-package --no-build-isolation-package " +
      "--no-build-package --no-binary-package --cache-dir --refresh-package -p --python --color --tls-ca-store " +
      "--allow-insecure-host --directory --project --config-file --extra --no-extra --group --no-group --only-group " +
      "--no-editable-package --package",
  ),
  isPinned: isPythonPinned,
  example: "==1.2.3",
};
const PIPX_VALUES = "--python -i --index-url --pip-args --python-args --fetch-python --cooldown --backend";

const RUNNERS: Readonly<Record<string, readonly Runner[]>> = {
  npx: [{ ...NPX, words: [] }],
  npm: [
    { ...NPX, words: ["exec"] },
    { ...NPX, words: ["x"] },
  ],
  pnpx: [{ ...DLX, words: [] }],
  pnpm: [{ ...DLX, words: ["dlx"] }],
  yarn: [{ ...DLX, words: ["dlx"] }],
  bunx: [{ ...DLX, words: [] }],
  bun: [{ ...DLX, words: ["x"] }],
  uvx: [{ ...UV, words: [], from: ["--from"] }],
  uv: [
    { ...UV, words: ["tool", "run"], from: ["--from"] },
    { ...UV, words: ["run"], runsFile: true },
  ],
  pipx: [{ ...UV, words: ["run"], from: ["--spec"], also: ["--with"], values: list(PIPX_VALUES) }],
  go: [{ words: ["run"], values: ["-C", "-mod", "-tags", "-exec"], isPinned: isGoPinned, example: "@v1.2.3" }],
};

/** The options of `docker run` that take no value (`docker run --help`). Every other one takes the next argument. */
const DOCKER_SWITCHES = new Set(
  list(
    "--detach --disable-content-trust --help --init --interactive --no-healthcheck --oom-kill-disable --privileged " +
      "--publish-all --quiet --read-only --replace --rm --sig-proxy --tty --use-api-socket",
  ),
);

/** Whether an option of `docker run` takes the argument after it: `-e` and `-ite` do, `-it` and `-eTOKEN` don't. */
function takesNext(option: string): boolean {
  if (option.includes("=")) return false;
  if (option.startsWith("--")) return !DOCKER_SWITCHES.has(option);
  const letters = option.slice(1).replace(/^[ditPq]+/, "");
  return letters.length === 1;
}

/** The options that take a value before the subcommand, of `docker --help` and podman(1). */
const DOCKER_VALUES = list(
  "--config -c --context -H --host -l --log-level --tlscacert --tlscert --tlskey --cdi-spec-dir --cgroup-manager " +
    "--conmon --connection --events-backend --hooks-dir --identity --imagestore --module --network-config-dir --out " +
    "--root --runroot --runtime --runtime-flag --ssh --storage-driver --storage-opt --tls-ca --tls-cert " +
    "--tls-details --tls-key --tmpdir --url --volumepath",
);

/**
 * The options before a subcommand's words and between them, and what comes after: `npm --silent exec orders` gives
 * `--silent` and `orders`. Nothing when the words aren't there.
 */
function subcommand(
  words: readonly string[],
  values: readonly string[],
  args: readonly string[],
): { readonly options: readonly string[]; readonly rest: readonly string[] } | undefined {
  const options: string[] = [];
  let at = 0;
  for (const word of words) {
    for (let arg = args[at]; arg?.startsWith("-"); arg = args[at]) {
      const next = at + (values.includes(arg) ? 2 : 1);
      options.push(...args.slice(at, next));
      at = next;
    }
    if (args[at] !== word) return undefined;
    at += 1;
  }
  return { options, rest: args.slice(at) };
}

function imageOf(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (!arg.startsWith("-")) return arg;
    if (takesNext(arg)) i += 1;
  }
  return undefined;
}

/** The packages that a runner's arguments name. What comes after the first argument is for the server. */
function packagesOf(runner: Runner, args: readonly string[]): readonly string[] {
  const { from = [], also = [], local = [] } = runner;
  const found: string[] = [];
  let hasFrom = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    const isLast = arg === "--";
    if (isLast || !arg.startsWith("-")) {
      const first = isLast ? args[i + 1] : arg;
      if (!hasFrom && runner.runsFile !== true && first !== undefined) found.push(first);
      break;
    }
    const equals = arg.indexOf("=");
    const option = equals === -1 ? arg : arg.slice(0, equals);
    if (local.includes(option)) return [];
    const isPackage = from.includes(option) || also.includes(option);
    if (!isPackage && !runner.values.includes(option)) continue;
    if (equals === -1) i += 1;
    hasFrom ||= from.includes(option);
    // `--with a,b` is two packages, and `a[b,c]` is one.
    if (isPackage) found.push(...(equals === -1 ? (args[i] ?? "") : arg.slice(equals + 1)).split(/,(?![^[]*\])/));
  }
  return found;
}

function isLoopback(host: string): boolean {
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127(?:\.\d+){3}$/.test(host);
}

function checkUrl(url: string): readonly string[] {
  // A host from a variable is some other computer, as far as anyone can read here.
  const { protocol = "", hostname = "" } =
    URL.parse(url.replaceAll(/:\$\{[^}]*\}/g, ":1").replaceAll(/\$\{[^}]*\}/g, "variable")) ?? {};
  const isPlain = protocol === "http:" || protocol === "ws:";
  return isPlain && !isLoopback(hostname)
    ? [`"${url}" sends every message and token in plain text, and whoever is in between can answer: use https`]
    : [];
}

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish"]);
/** `API_KEY=x` and `API_KEY="$(cat key)"` before a command. */
const ASSIGNMENTS_RE = /^\s*(?:\w+=(?:\$\([^)]*\)|"[^"]*"|'[^']*'|[^\s"'$]|\$(?!\())*\s+)+/;

/** What is wrong with a command line, also with one inside it. */
function checkCommand([command = "", ...args]: readonly string[]): readonly string[] {
  const name = basename(command.replaceAll("\\", "/"))
    .toLowerCase()
    .replace(/\.(?:exe|cmd)$/, "");

  if (SHELLS.has(name)) {
    const at = args.findIndex((arg) => /^-\w*c$/.test(arg));
    const script = at === -1 ? "" : (args[at + 1] ?? "");
    return script
      .split(/&&|\|\||[;|&\n]/)
      .flatMap((line) => checkCommand(line.replace(ASSIGNMENTS_RE, "").replaceAll(/["']/g, "").trim().split(/\s+/)));
  }
  if (name === "cmd") return checkCommand(args.slice(args.findIndex((arg) => /^\/c$/i.test(arg)) + 1));
  if (name === "exec") return checkCommand(args);
  if (name === "env") {
    const start = args.findIndex((arg) => !arg.startsWith("-") && !arg.includes("="));
    return start === -1 ? [] : checkCommand(args.slice(start));
  }

  if (name === "docker" || name === "podman") {
    const run = subcommand(["run"], DOCKER_VALUES, args) ?? subcommand(["container", "run"], DOCKER_VALUES, args);
    const image = run && imageOf(run.rest);
    return image === undefined || isImagePinned(image)
      ? []
      : [`"${image}" is another image whenever its author pushes one: name a full version, or its @sha256: digest`];
  }

  const [call] = (RUNNERS[name] ?? []).flatMap((runner) => {
    const found = subcommand(runner.words, [...runner.values, ...(runner.from ?? []), ...(runner.also ?? [])], args);
    return found ? [{ runner, args: [...found.options, ...found.rest] }] : [];
  });
  if (call === undefined) {
    // `op run -- npx …`, and others that run what comes after it.
    const start = args.indexOf("--");
    return RUNNERS[name] !== undefined || start === -1 ? [] : checkCommand(args.slice(start + 1));
  }
  const { runner } = call;
  const packages = packagesOf(runner, call.args);
  return [
    ...packages
      .filter((spec) => !LOCAL_RE.test(spec) && !runner.isPinned(spec))
      .map((spec) => `"${spec}" runs whatever was published last: name the exact version, as in ${runner.example}`),
    // It connects to the server at the address that it gets.
    ...(packages.some((spec) => spec.startsWith("mcp-remote@")) ? args.flatMap(checkUrl) : []),
  ];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What a variable's default makes of the text. One with no default stays as it is. */
const expand = (text: string): string => text.replaceAll(/\$\{\w+:-([^}]*)\}/g, "$1");

/** Claude Code and Cursor write `mcpServers`, VS Code `servers`, and a plugin the servers alone. */
export function checkMcpConfig(text: string): readonly McpFinding[] {
  const config: unknown = JSON.parse(text);
  if (!isRecord(config)) throw new Error("not an object of MCP servers");
  const servers = config["mcpServers"] ?? config["servers"] ?? config;
  const lines = text.split("\n");

  return Object.entries(isRecord(servers) ? servers : {}).flatMap(([server, entry]) => {
    if (!isRecord(entry)) return [];
    const { command, args, url } = entry;
    const words = (Array.isArray(args) ? args : []).filter((arg) => typeof arg === "string").map(expand);
    // Some configs hold the whole line in `command`. A path with a space in it is no runner's name.
    const line = typeof command === "string" ? expand(command).trim() : "";
    const messages = [
      ...checkCommand(words.length === 0 ? line.split(/\s+/) : [line, ...words]),
      ...(typeof url === "string" ? checkUrl(expand(url)) : []),
    ];
    const at = lines.findIndex((source) => source.includes(`${JSON.stringify(server)}:`));
    return messages.map((message) => ({ server, line: at + 1 || 1, message }));
  });
}

function parseCli(args: readonly string[]): readonly string[] {
  const { positionals } = parseArgs({ args: [...args], options: {}, allowPositionals: true });
  if (positionals.length > 0) return positionals;
  if (existsSync(".mcp.json")) return [".mcp.json"];
  console.log("check-mcp: no .mcp.json here, so there is nothing to check");
  return [];
}

function runCli(): void {
  let failed = false;
  let file = "";
  try {
    for (file of parseCli(process.argv.slice(2))) {
      for (const { server, line, message } of checkMcpConfig(readFileSync(file, "utf8"))) {
        failed = true;
        console.error(`${file}:${String(line)}: server ${JSON.stringify(server)}: ${message}`);
      }
    }
  } catch (error) {
    // A file that it can't read must not pass as a good one.
    console.error(`check-mcp: ${file}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
  if (failed) process.exit(1);
}

if (import.meta.main) {
  runCli();
}
