/** Runs one child process with a hard timeout, on the host or inside a container built from `evals/Dockerfile`. */
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

export type ProcessResult = {
  /** 124 after a timeout, 127 when the program could not be spawned. */
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly wallTimeMs: number;
  readonly stdout: string;
  readonly stderr: string;
  /** Set when the process never started, so nothing it was meant to do can be judged. */
  readonly spawnError?: string;
};

/** What the language toolchains need to start and to find their caches. It holds no credentials and no repository path. */
export const TOOL_ENV_KEYS: readonly string[] = [
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "TMPDIR",
  "TEMP",
  "TMP",
  "GOPATH",
  "GOMODCACHE",
  "GOCACHE",
  "CARGO_HOME",
  "RUSTUP_HOME",
];

/** Copies only the named variables of the harness's own environment. */
export function pickHostEnv(keys: readonly string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(keys.flatMap((key) => (process.env[key] === undefined ? [] : [[key, process.env[key]]])));
}

export const CONTAINER_WORKDIR = "/workspace";
const CONTAINER_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const CONTAINER_KIT_DIR = "/opt/coding-kit";

export type ContainerOptions = {
  readonly image: string;
  readonly name: string;
  readonly network: "none" | "bridge";
  readonly workdir: string;
  /** Puts the image's kit tools on PATH. Without it an empty folder hides them, so the arms stay apart. */
  readonly kitTools: boolean;
  /** Extra `-v` mounts, as `host:container`. */
  readonly mounts?: readonly string[];
  /** `KEY=value`, or a bare `KEY` that Docker copies from its own environment so the value stays out of `ps`. */
  readonly env?: readonly string[];
  readonly program: string;
  readonly args: readonly string[];
};

export function newContainerName(role: "agent" | "grade" | "checks" | "probe"): string {
  return `coding-kit-eval-${role}-${randomUUID()}`;
}

/** `docker run` arguments that mount only the workspace. They run as the caller, so the host can delete what they write. */
export function containerRunArgs(options: ContainerOptions): string[] {
  const { getuid, getgid } = process;
  return [
    "run",
    "--rm",
    "--init",
    "--name",
    options.name,
    `--network=${options.network}`,
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    ...(getuid !== undefined && getgid !== undefined ? ["--user", `${String(getuid())}:${String(getgid())}`] : []),
    "-v",
    `${options.workdir}:${CONTAINER_WORKDIR}`,
    ...(options.mounts ?? []).flatMap((mount) => ["-v", mount]),
    ...(options.kitTools ? [] : ["--tmpfs", `${CONTAINER_KIT_DIR}:ro`]),
    "-w",
    CONTAINER_WORKDIR,
    "-e",
    `PATH=${options.kitTools ? `${CONTAINER_KIT_DIR}/bin:` : ""}${CONTAINER_PATH}`,
    "-e",
    "GOWORK=off",
    ...(options.env ?? []).flatMap((entry) => ["-e", entry]),
    options.image,
    options.program,
    ...options.args,
  ];
}

/** Killing the `docker run` client leaves the container running, so a timeout kills the container by its name. */
export function killContainer(name: string): void {
  spawnSync("docker", ["kill", name], { stdio: "ignore", timeout: 15_000 });
  spawnSync("docker", ["rm", "--force", name], { stdio: "ignore", timeout: 15_000 });
}

export async function runProcess(options: {
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
  readonly containerName?: string;
}): Promise<ProcessResult> {
  const started = Date.now();
  const { promise, resolve } = Promise.withResolvers<ProcessResult>();
  let stdout = "";
  let stderr = "";
  let timedOut = false;

  const child = spawn(options.program, options.args, {
    cwd: options.cwd,
    detached: true,
    env: options.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const timer = setTimeout(() => {
    timedOut = true;
    if (options.containerName !== undefined) killContainer(options.containerName);
    try {
      // The whole group: a shell's children outlive the shell.
      if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }, options.timeoutMs);

  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  child.on("error", (error: NodeJS.ErrnoException) => {
    clearTimeout(timer);
    resolve({
      exitCode: 127,
      timedOut,
      wallTimeMs: Date.now() - started,
      stdout,
      stderr,
      spawnError: `${options.program} did not start (${error.code ?? "SPAWN_ERROR"}): ${error.message}`,
    });
  });
  child.on("close", (code) => {
    clearTimeout(timer);
    resolve({ exitCode: timedOut ? 124 : (code ?? 1), timedOut, wallTimeMs: Date.now() - started, stdout, stderr });
  });
  return await promise;
}
