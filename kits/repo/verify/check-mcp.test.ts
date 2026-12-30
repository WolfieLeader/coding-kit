import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { checkMcpConfig } from "./check-mcp.ts";

const SHA = "4f2d1c9b8a7e6f5d4c3b2a1908f7e6d5c4b3a291";
const DIGEST = `sha256:${"0123456789abcdef".repeat(4)}`;

const command = (line: string): unknown => {
  const [name, ...args] = line.split(" ");
  return { command: name, args };
};
const messages = (server: unknown): string[] =>
  checkMcpConfig(JSON.stringify({ mcpServers: { orders: server } })).map(({ message }) => message);

describe("check-mcp", () => {
  it.each([
    ["npx -y orders-mcp", "orders-mcp"],
    ["npx --yes @acme/orders-mcp", "@acme/orders-mcp"],
    ["npx -y orders-mcp@latest", "orders-mcp@latest"],
    ["npx -y orders-mcp@^1.2.3", "orders-mcp@^1.2.3"],
    ["npx -y orders-mcp@1", "orders-mcp@1"],
    ["npx --registry https://registry.example.com -y orders-mcp --port 3000", "orders-mcp"],
    ["npx -y --package=orders-mcp orders", "orders-mcp"],
    ["npx -y -p orders-mcp@1.2.3 -p users-mcp orders", "users-mcp"],
    ["docker run --rm node:26.1.0 npx -y orders-mcp", "orders-mcp"],
    ["docker run --rm --entrypoint npx node:26.1.0 -y orders-mcp", "orders-mcp"],
    ["docker run --rm --entrypoint=npx node:26.1.0 -y orders-mcp", "orders-mcp"],
    ["timeout 60 npx -y orders-mcp", "orders-mcp"],
    ["timeout -k 5 --signal=KILL 60s npx -y orders-mcp", "orders-mcp"],
    ["nohup nice -n 10 npx -y orders-mcp", "orders-mcp"],
    ["npx -y github:acme/orders-mcp", "github:acme/orders-mcp"],
    ["npx -y acme/orders-mcp#main", "acme/orders-mcp#main"],
    ["npx.cmd -y orders-mcp", "orders-mcp"],
    ["/usr/local/bin/npx -y orders-mcp", "orders-mcp"],
    ["cmd /c npx -y orders-mcp", "orders-mcp"],
    ["env LOG_LEVEL=debug npx -y orders-mcp", "orders-mcp"],
    ["op run --env-file=orders.env -- npx -y orders-mcp", "orders-mcp"],
    ["npm exec -y -- orders-mcp", "orders-mcp"],
    ["pnpm dlx orders-mcp", "orders-mcp"],
    ["yarn dlx orders-mcp", "orders-mcp"],
    ["bunx orders-mcp", "orders-mcp"],
    ["bun x orders-mcp", "orders-mcp"],
    [`npx -y orders-mcp@\${ORDERS_VERSION}`, `orders-mcp@\${ORDERS_VERSION}`],
    ["uvx orders-mcp", "orders-mcp"],
    ["uvx orders-mcp@latest", "orders-mcp@latest"],
    ["uvx orders-mcp>=1.2.3", "orders-mcp>=1.2.3"],
    ["uvx --python 3.14 orders-mcp", "orders-mcp"],
    ["uvx --from orders-mcp[cli] orders", "orders-mcp[cli]"],
    ["uvx --from git+https://github.com/acme/orders-mcp orders", "git+https://github.com/acme/orders-mcp"],
    ["uvx --with httpx orders-mcp==1.2.3", "httpx"],
    ["uv tool run orders-mcp", "orders-mcp"],
    ["uv run --with mcp[cli] mcp run server.py", "mcp[cli]"],
    ["pipx run orders-mcp", "orders-mcp"],
    ["go run example.com/orders/cmd/mcp@latest", "example.com/orders/cmd/mcp@latest"],
    ["docker run -i --rm mcp/orders", "mcp/orders"],
    ["docker run -i --rm mcp/orders:latest", "mcp/orders:latest"],
    ["docker run -i --rm -e TOKEN --name orders -v /tmp:/data:ro mcp/orders:latest --port 3000", "mcp/orders:latest"],
    ["docker run -ie TOKEN registry.example.com:5000/orders", "registry.example.com:5000/orders"],
    ["podman run --rm mcp/orders:main", "mcp/orders:main"],
    ["docker container run mcp/orders:1", "mcp/orders:1"],
    ...[
      "1-alpine",
      "1.2-alpine",
      "latest-arm64",
      "py3",
      "24-slim",
      "v2",
      "main-1",
      "1.2-node24.1.0",
      "stable-2026",
    ].map((tag): [string, string] => [`docker run --rm mcp/orders:${tag}`, `mcp/orders:${tag}`]),
    // Options before the subcommand, and between its words.
    ["npm --silent exec -y -- orders-mcp", "orders-mcp"],
    ["npm --prefix tools exec orders-mcp", "orders-mcp"],
    ["npm --package=orders-mcp exec orders", "orders-mcp"],
    ["pnpm --silent dlx orders-mcp", "orders-mcp"],
    ["pnpm -C tools --filter web dlx orders-mcp", "orders-mcp"],
    ["yarn --cwd tools dlx orders-mcp", "orders-mcp"],
    ["bun --silent x orders-mcp", "orders-mcp"],
    ["uv -q tool run orders-mcp", "orders-mcp"],
    ["uv tool --offline run orders-mcp", "orders-mcp"],
    ["uv --directory tools run --with httpx server.py", "httpx"],
    ["docker --context x run mcp/orders", "mcp/orders"],
    ["docker -H tcp://10.0.0.8:2376 --debug container run mcp/orders", "mcp/orders"],
    ["podman --log-level=error run mcp/orders", "mcp/orders"],
    // Options of env, and of the shell of Windows, take a value or hold the whole line.
    ["env -u HOME npx -y orders-mcp", "orders-mcp"],
    ["env -i --chdir tools -C .. --unset=HOME npx -y orders-mcp", "orders-mcp"],
    ["env - PATH=/bin -- npx -y orders-mcp", "orders-mcp"],
    ["cmd /d /s /c npx -y orders-mcp", "orders-mcp"],
    ["docker run -- mcp/orders:latest", "mcp/orders:latest"],
    ...["--no-hosts", "--no-hostname", "--http-proxy", "--env-host", "--rmi", "--read-only-tmpfs", "--passwd"].map(
      (option): [string, string] => [`podman run ${option} mcp/orders:latest`, "mcp/orders:latest"],
    ),
    // A server gets nothing of what follows the #, so it can send another file tomorrow.
    [`npx -y https://example.com/orders.tgz#${SHA}`, `https://example.com/orders.tgz#${SHA}`],
    [`npx -y http://github.com/acme/orders-mcp#${SHA}`, `http://github.com/acme/orders-mcp#${SHA}`],
    ["npx --no=false orders-mcp", "orders-mcp"],
    ["npx --no --yes orders-mcp", "orders-mcp"],
    ["uvx --with-editable git+https://example.com/orders orders-mcp==1.2.3", "git+https://example.com/orders"],
  ])("refuses %s", (line, named) => {
    expect(messages(command(line))).toStrictEqual([expect.stringContaining(`"${named}"`)]);
  });

  it.each([
    "npx -y orders-mcp@1.2.3",
    "npx -y @acme/orders-mcp@1.2.3-beta.1 --root .",
    "npx -y orders@npm:@acme/orders-mcp@1.2.3",
    `npx -y github:acme/orders-mcp#${SHA}`,
    `npx -y https://github.com/acme/orders-mcp#${SHA}`,
    `npx -y git+https://git.example.com/acme/orders-mcp.git#${SHA}`,
    "npx --yes --no orders-mcp",
    "npx --no=true orders-mcp",
    "uvx --with-editable ./tools/orders orders-mcp==1.2.3",
    "env -u HOME -C tools LOG_LEVEL=debug npx -y orders-mcp@1.2.3",
    "docker run -- mcp/orders:1.2.3",
    "podman run --no-hosts --hostname orders mcp/orders:1.2.3",
    "podman run --rootfs ./image serve",
    "npx -y ./tools/orders-mcp",
    // It runs what the lock file has, or nothing.
    "npx --no orders-mcp",
    "npx --no-install orders-mcp",
    "npx -y -p orders-mcp@1.2.3 orders --package users",
    `npx -y orders-mcp@\${ORDERS_VERSION:-1.2.3}`,
    "pnpm dlx --package orders-mcp@1.2.3 orders",
    "pnpm exec orders-mcp",
    "pnpm run mcp",
    "uvx orders-mcp==1.2.3",
    "uvx orders-mcp@1.2.3",
    "uvx --from orders-mcp[cli,http]==1.2.3 orders",
    `uvx --from git+https://github.com/acme/orders-mcp@${SHA} orders`,
    "uvx --with httpx==0.28.1,mcp[cli,ws]==1.9.0 orders-mcp==1.2.3",
    "uv run server.py",
    "uv --directory tools/mcp run server.py --with a-word",
    "go run example.com/orders/cmd/mcp@v1.2.3 mcp",
    "go run ./cmd/mcp",
    "docker run -i --rm mcp/orders:1.2.3",
    `docker run -i --rm registry.example.com:5000/mcp/orders@${DIGEST}`,
    "docker run --rm -p 127.0.0.1:3000:3000 -it --env=TOKEN mcp/orders:v1.2.3 latest",
    "docker run --rm mcp/orders:1.2.3-alpine",
    "docker run --rm node:26.1.0 npx -y orders-mcp@1.2.3",
    "docker run --rm --entrypoint npx node:26.1.0 -y orders-mcp@1.2.3",
    "timeout 60 npx -y orders-mcp@1.2.3",
    "timeout 60 node tools/mcp.ts",
    "docker run --rm mcp/orders:RELEASE.2026-12-15T08-15-23Z",
    "docker run --rm mcp/orders:noble-20261215",
    "docker run --rm mcp/orders:sha-4f2d1c9",
    `docker run --rm mcp/orders:${SHA}`,
    `docker run --rm mcp/orders:latest@${DIGEST}`,
    "docker --context x run mcp/orders:1.2.3",
    "docker --context run ps",
    "docker compose up mcp",
    "npm --silent exec orders-mcp@1.2.3",
    "npm --no exec orders-mcp",
    "npm --silent run exec",
    "pnpm --filter dlx run mcp",
    "uv -q tool run orders-mcp==1.2.3",
    "node tools/mcp.ts",
    "orders-mcp serve",
  ])("passes %s", (line) => {
    expect(messages(command(line))).toStrictEqual([]);
  });

  it("reads the command that a shell runs, and one written as a single line", () => {
    expect(messages({ command: "sh", args: ["-c", "cd tools && exec npx -y 'orders-mcp'"] })).toHaveLength(1);
    expect(messages({ command: "bash", args: ["-lc", "npx -y orders-mcp@1.2.3"] })).toStrictEqual([]);
    expect(messages({ command: "npx -y orders-mcp" })).toHaveLength(1);
  });

  // Each has the line in one argument.
  it.each([
    ["env", "-S", "npx -y orders-mcp"],
    ["env", "-iS", "LOG_LEVEL=debug npx -y", "orders-mcp"],
    ["env", "--split-string=npx -y 'orders-mcp'"],
    ["cmd", "/c", "npx -y orders-mcp"],
    ["cmd.exe", "/C", "cd tools && npx.cmd -y orders-mcp"],
    ["sh", "-ce", "npx -y orders-mcp"],
    ["sh", "-c", "--", "npx -y orders-mcp"],
    ["bash", "-c", "-e", "npx -y orders-mcp"],
    ["bash", "-euxc", "npx -y orders-mcp"],
    ["sh", "-c", "(npx -y orders-mcp)"],
    ["sh", "-c", "(cd tools && npx -y orders-mcp)"],
    ["sh", "-c", "{ npx -y orders-mcp; }"],
    ["bash", "-c", "bash -c 'npx -y orders-mcp'"],
    ["bash", "-c", "cd tools && sh -c 'cd mcp && npx -y orders-mcp'"],
    ["timeout", "60", "bash", "-c", "npx -y orders-mcp"],
    ["docker", "run", "node:26.1.0", "sh", "-c", "npx -y orders-mcp"],
    ["npx -y orders-mcp", "--port", "3000"],
    ["docker run", "-i", "node:26.1.0", "npx", "-y", "orders-mcp"],
  ])("reads the line that %s %s gets", (name, ...args) => {
    const [pinned = "", ...rest] = [name, ...args].map((arg) => arg.replace("orders-mcp", "orders-mcp@1.2.3"));
    expect(messages({ command: name, args })).toStrictEqual([expect.stringContaining('"orders-mcp"')]);
    expect(messages({ command: pinned, args: rest })).toStrictEqual([]);
  });

  it.each([
    "API_KEY=x npx -y orders-mcp",
    "cd tools && API_KEY=x LOG_LEVEL= npx -y orders-mcp",
    "API_KEY='a key' npx -y orders-mcp",
    'API_KEY="$(cat key.txt)" npx -y orders-mcp',
    "API_KEY=$(op read op://dev/orders/key) exec npx -y orders-mcp",
  ])("reads the command after the variables that a shell sets: %s", (script) => {
    expect(messages({ command: "sh", args: ["-c", script] })).toStrictEqual([expect.stringContaining('"orders-mcp"')]);
    expect(messages({ command: "sh", args: ["-c", script.replace("orders-mcp", "orders-mcp@1.2.3")] })).toStrictEqual(
      [],
    );
  });

  it.each([
    "http://mcp.example.com/mcp",
    "HTTP://10.0.0.8:3000/sse",
    "ws://mcp.example.com",
    "http://localhost.example.com/mcp",
    `http://\${MCP_HOST}/mcp`,
    `http://\${input:host}/mcp`,
    `http://\${env:HOST}/mcp`,
    `http://mcp.example.com:\${input:port}/mcp`,
    `\${MCP_URL:-http://mcp.example.com}/mcp`,
    `\${env:MCP_URL:-http://mcp.example.com}/mcp`,
    `\${MCP_URL-http://mcp.example.com}/mcp`,
    `\${MCP_URL:=http://mcp.example.com}/mcp`,
    `\${MCP_URL:-\${OLD_URL:-http://mcp.example.com}}/mcp`,
  ])("refuses the plain address %s", (url) => {
    expect(messages({ type: "http", url })).toStrictEqual([expect.stringContaining("https")]);
  });

  it.each([
    "https://mcp.example.com/mcp",
    "wss://mcp.example.com",
    "http://localhost:3000/mcp",
    "http://orders.localhost/mcp",
    "http://127.0.0.1:3000/mcp",
    "http://127.8.0.1/mcp",
    "http://[::1]:3000/mcp",
    // What it holds is known only when it runs.
    `\${MCP_URL}/mcp`,
    `\${input:url}`,
    `\${env:MCP_URL:-https://mcp.example.com}/mcp`,
    `https://\${input:host}/mcp`,
    `http://localhost:\${env:PORT}/mcp`,
  ])("passes the address %s", (url) => {
    expect(messages({ type: "http", url })).toStrictEqual([]);
  });

  it("reads the address that mcp-remote gets", () => {
    expect(messages(command("npx -y mcp-remote@0.1.38 http://mcp.example.com/sse"))).toHaveLength(1);
    expect(messages(command("npx -y mcp-remote@0.1.38 https://mcp.example.com/sse"))).toStrictEqual([]);
    expect(messages(command("npx -y mcp-remote@0.1.38 http://localhost:3000/sse"))).toStrictEqual([]);
  });

  it("names the server and its line, in each shape that clients read", () => {
    const text =
      '{\n  "servers": {\n    "users": { "command": "node" },\n    "orders": {\n      "command": "uvx",\n      "args": ["orders-mcp"]\n    }\n  }\n}\n';
    const found = checkMcpConfig(text);
    expect(found.map(({ server, line }) => ({ server, line }))).toStrictEqual([{ server: "orders", line: 4 }]);
    expect(found[0]?.message).toContain('"orders-mcp"');
    expect(checkMcpConfig('{ "orders": { "command": "uvx", "args": ["orders-mcp"] } }')).toHaveLength(1);
    expect(checkMcpConfig('{ "mcpServers": {} }')).toStrictEqual([]);
    expect(checkMcpConfig('{ "mcpServers": { "a": null, "b": { "command": 1, "args": [2] } } }')).toStrictEqual([]);
  });

  describe("from the command line", () => {
    const dirs: string[] = [];
    afterEach(() => {
      for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    });
    const run = (files: Readonly<Record<string, string>>, ...args: readonly string[]) => {
      const dir = mkdtempSync(join(tmpdir(), "coding-kit-mcp-"));
      dirs.push(dir);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
      return spawnSync(process.execPath, [join(import.meta.dirname, "check-mcp.ts"), ...args], {
        cwd: dir,
        encoding: "utf8",
      });
    };
    const bad = '{ "mcpServers": { "orders": { "command": "npx", "args": ["-y", "orders-mcp"] } } }';
    const good = bad.replace("orders-mcp", "orders-mcp@1.2.3");

    it.each<[string, Record<string, string>, string[], number, string]>([
      ["reads .mcp.json", { ".mcp.json": bad }, [], 1, '.mcp.json:1: server "orders"'],
      ["passes a good one", { ".mcp.json": good }, [], 0, ""],
      ["says that a project has none", {}, [], 0, "no .mcp.json"],
      ["reads the files it is given", { ".mcp.json": good, "mcp.json": bad }, ["mcp.json"], 1, "mcp.json:1:"],
      ["refuses a file that isn't there", { ".mcp.json": good }, ["nosuch.json"], 2, "nosuch.json"],
      ["refuses what is no JSON", { ".mcp.json": "{" }, [], 2, ".mcp.json"],
      ["refuses a list", { ".mcp.json": "[]" }, [], 2, ".mcp.json"],
      ["refuses an option", { ".mcp.json": good }, ["--ignore"], 2, "--ignore"],
    ])("%s", (_name, files, args, status, said) => {
      const { status: got, stdout, stderr } = run(files, ...args);
      expect(`${stdout}${stderr}`).toContain(said);
      expect(got).toBe(status);
    });
  });
});
