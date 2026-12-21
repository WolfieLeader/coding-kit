export type HttpProbe = {
  readonly kind: "http";
  readonly name: string;
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly expectStatus: number;
  readonly expectBodyIncludes?: string;
  readonly timeoutMs?: number;
};

export type CliProbe = {
  readonly kind: "cli";
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly expectExitCode: number;
  readonly expectStdoutIncludes?: string;
  readonly timeoutMs?: number;
};

export type BrowserProbe = {
  readonly kind: "browser";
  readonly name: string;
  readonly path: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly screenshotFile: string;
  readonly timeoutMs?: number;
};

export type FeatureProbe = HttpProbe | CliProbe | BrowserProbe;

export type ProofArtifactSpec = {
  readonly name: string;
  readonly kind: "json" | "text" | "screenshot" | "trace";
  readonly required: boolean;
};

export type FeatureSpec = {
  readonly id: string;
  readonly title: string;
  readonly owner: string;
  readonly routes: readonly string[];
  readonly probes: readonly FeatureProbe[];
  readonly artifacts: readonly ProofArtifactSpec[];
};

/**
 * Starter feature map pairing user-facing flows with deterministic probes and proof artifacts.
 * Adapt each entry to your service endpoints, CLI commands, and headless browser scripts.
 */
export const FEATURE_MAP: readonly FeatureSpec[] = [
  {
    id: "health",
    title: "Service health endpoint",
    owner: "platform",
    routes: ["/healthz"],
    probes: [
      {
        kind: "http",
        name: "healthz-ok",
        method: "GET",
        path: "/healthz",
        expectStatus: 200,
        expectBodyIncludes: "ok",
        timeoutMs: 5_000,
      },
    ],
    artifacts: [{ name: "healthz-ok.json", kind: "json", required: true }],
  },
  {
    id: "runtime-cli",
    title: "CLI runtime check",
    owner: "platform",
    routes: [],
    probes: [
      {
        kind: "cli",
        name: "node-version",
        command: "node",
        args: ["--version"],
        expectExitCode: 0,
        expectStdoutIncludes: "v26.",
        timeoutMs: 5_000,
      },
    ],
    artifacts: [{ name: "node-version.txt", kind: "text", required: true }],
  },
  {
    id: "home-render",
    title: "Home page headless render",
    owner: "web",
    routes: ["/"],
    probes: [
      {
        kind: "browser",
        name: "home-desktop",
        path: "/",
        command: "pnpm",
        args: ["exec", "playwright", "test", "e2e/home.spec.ts", "--project=desktop-chromium"],
        screenshotFile: "home-desktop.png",
        timeoutMs: 30_000,
      },
    ],
    artifacts: [{ name: "home-desktop.png", kind: "screenshot", required: true }],
  },
];

export function selectFeatures(
  map: readonly FeatureSpec[],
  ids: readonly string[],
): readonly FeatureSpec[] {
  if (ids.length === 0) {
    return map;
  }
  const wanted = new Set(ids);
  const selected = map.filter((feature) => wanted.has(feature.id));
  for (const id of wanted) {
    if (!selected.some((feature) => feature.id === id)) {
      throw new Error(`Unknown feature id: ${id}`);
    }
  }
  return selected;
}
