import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";

import {
  FEATURE_MAP,
  selectFeatures,
  type BrowserProbe,
  type CliProbe,
  type FeatureProbe,
  type FeatureSpec,
  type HttpProbe,
} from "./feature-map.ts";

export type ProbeStatus = "passed" | "failed" | "skipped";

export type ProbeResult = {
  readonly featureId: string;
  readonly probeName: string;
  readonly kind: FeatureProbe["kind"];
  readonly status: ProbeStatus;
  readonly ok: boolean;
  readonly durationMs: number;
  readonly detail: string;
  readonly artifactPath?: string;
  readonly videoPath?: string;
};

export type VerificationSummary = {
  readonly generatedAt: string;
  readonly baseUrl: string;
  readonly dryRun: boolean;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly results: readonly ProbeResult[];
};

export type RunVerificationOptions = {
  readonly features?: readonly FeatureSpec[];
  readonly featureIds?: readonly string[];
  readonly baseUrl: string;
  readonly outDir: string;
  readonly dryRun?: boolean;
  readonly record?: boolean;
};

export function comparisonVerdict(before: ProbeStatus | undefined, after: ProbeStatus | undefined) {
  if (!before || !after || before === "skipped" || after === "skipped") return "inconclusive";
  if (after === "failed") return before === "passed" ? "regressed" : "still failing";
  return before === "failed" ? "fixed" : "unchanged";
}

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 256 * 1024;
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
/**
 * What follows one of the names: `token=x`, `"password": "x y"`, the same inside a JSON string, whose quotes
 * are `\\"`, or a quoted value that was cut before its end.
 */
function secretAfter(names: string, unquoted: string): RegExp {
  // The value may end in backslashes of its own. Each one is written as two, at every level of JSON.
  const quoted = String.raw`(\\*)(["'])[\s\S]*?(?:(?<!\\)(?:(?:\2\\){2})*\2\3|$)`;
  return new RegExp(String.raw`((?:${names})\\*["']?\s*[:=]\s*)(?:${quoted}|${unquoted})`, "gi");
}
const SECRET_RES: readonly RegExp[] = [
  // `Authorization: Bearer x`, or any other scheme.
  secretAfter("authorization", String.raw`(?:[\w-]+[ \t]+)?[^\s",;}]+`),
  // A cookie header holds many, so all of its line goes.
  secretAfter("cookie", String.raw`[^\r\n]+`),
  secretAfter(
    "token|(?:api|private|access|secret)[_-]?key(?:[_-]?base)?|secret|password|passwd|passphrase|bearer|credentials?|jwt|session(?:[_-]?id)?",
    String.raw`[^\s",;}]+`,
  ),
  /\b(bearer\s+)[\w.~+/-]+=*/gi,
  // A JWT, with no name beside it.
  /(^|[^\w-])eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g,
];

function assertSafeSegment(value: string, label: string): string {
  if (!SAFE_SEGMENT_RE.test(value) || value.includes("..")) {
    throw new RangeError(`Unsafe ${label} path segment: ${JSON.stringify(value)}`);
  }
  return value;
}

function sanitizeUrl(rawUrl: string): string {
  const parsed = URL.parse(rawUrl);
  if (parsed === null) return "<invalid-url>";
  parsed.username = "";
  parsed.password = "";
  parsed.search = parsed.search.length > 0 ? "?REDACTED" : "";
  return parsed.toString();
}

function redactText(text: string): string {
  return SECRET_RES.reduce((redacted, secret) => redacted.replace(secret, "$1[REDACTED]"), text);
}

async function readBoundedText(
  response: Response,
  maxBytes: number,
): Promise<{ readonly text: string; readonly truncated: boolean }> {
  if (response.body === null) {
    return { text: "", truncated: false };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    for (;;) {
      const next: { readonly value?: Uint8Array } = await reader.read();
      const { value } = next;
      if (value === undefined) break;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
        }
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder().decode(combined), truncated };
}

function minimalBrowserEnv(targetUrl: string, screenshotPath: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    HEADLESS: "1",
    VERIFY_TARGET_URL: targetUrl,
    VERIFY_SCREENSHOT_PATH: screenshotPath,
  };
  for (const key of ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "CI", "PLAYWRIGHT_BROWSERS_PATH", "NODE_OPTIONS"]) {
    const val = process.env[key];
    if (val !== undefined) {
      env[key] = val;
    }
  }
  return env;
}

async function runHttpProbe(
  featureId: string,
  probe: HttpProbe,
  baseUrl: string,
  outDir: string,
): Promise<ProbeResult> {
  const started = Date.now();
  const safeName = assertSafeSegment(probe.name, "probe name");
  const url = new URL(probe.path, baseUrl).toString();

  try {
    const response = await fetch(url, {
      method: probe.method,
      ...(probe.headers !== undefined ? { headers: probe.headers } : {}),
      ...(probe.body !== undefined ? { body: probe.body } : {}),
      // So a 302 counts as a 302, and another site never gets the headers.
      redirect: "manual",
      signal: AbortSignal.timeout(probe.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });

    const { text: bodyText, truncated } = await readBoundedText(response, MAX_BODY_BYTES);
    const artifactPath = join(outDir, `${safeName}.json`);
    writeFileSync(
      artifactPath,
      `${JSON.stringify(
        {
          url: sanitizeUrl(url),
          status: response.status,
          truncated,
          body: redactText(bodyText),
        },
        null,
        2,
      )}\n`,
      "utf8",
    );

    const statusOk = response.status === probe.expectStatus;
    const bodyOk = probe.expectBodyIncludes === undefined || bodyText.includes(probe.expectBodyIncludes);
    const ok = statusOk && bodyOk;
    const detail = ok
      ? `HTTP ${String(response.status)}`
      : `expected status ${String(probe.expectStatus)} (got ${String(response.status)})${
          bodyOk ? "" : ` and body including ${JSON.stringify(probe.expectBodyIncludes)}`
        }`;

    return {
      featureId,
      probeName: probe.name,
      kind: probe.kind,
      status: ok ? "passed" : "failed",
      ok,
      durationMs: Date.now() - started,
      detail,
      artifactPath,
    };
  } catch (error) {
    return {
      featureId,
      probeName: probe.name,
      kind: probe.kind,
      status: "failed",
      ok: false,
      durationMs: Date.now() - started,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function runCliProbe(featureId: string, probe: CliProbe, outDir: string): ProbeResult {
  const started = Date.now();
  const safeName = assertSafeSegment(probe.name, "probe name");
  const res = spawnSync(probe.command, probe.args, {
    encoding: "utf8",
    timeout: probe.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxBuffer: MAX_BODY_BYTES,
  });

  const artifactPath = join(outDir, `${safeName}.txt`);
  // Both are null when the command can't start, whatever their types say.
  const output = [res.stdout, res.stderr].filter(Boolean).join("");
  const combined = redactText(output).slice(0, MAX_BODY_BYTES);
  writeFileSync(artifactPath, combined, "utf8");

  const ok =
    res.error === undefined &&
    res.status === probe.expectExitCode &&
    (probe.expectStdoutIncludes === undefined || res.stdout.includes(probe.expectStdoutIncludes));
  const detail = ok
    ? `exit ${String(res.status)}`
    : res.error !== undefined
      ? res.error.message
      : `expected exit ${String(probe.expectExitCode)} (got ${String(res.status)})`;

  return {
    featureId,
    probeName: probe.name,
    kind: probe.kind,
    status: ok ? "passed" : "failed",
    ok,
    durationMs: Date.now() - started,
    detail,
    artifactPath,
  };
}

function runBrowserProbe(
  featureId: string,
  probe: BrowserProbe,
  baseUrl: string,
  outDir: string,
  record: boolean,
): ProbeResult {
  const started = Date.now();
  const safeScreenshot = assertSafeSegment(probe.screenshotFile, "screenshot file");
  const screenshotPath = join(outDir, safeScreenshot);
  // Remove any stale screenshot from a previous run so only fresh output counts.
  rmSync(screenshotPath, { force: true });
  const targetUrl = new URL(probe.path, baseUrl).toString();
  const env = minimalBrowserEnv(targetUrl, screenshotPath);
  const videoPath = record ? join(outDir, safeScreenshot + ".webm") : undefined;
  if (videoPath) {
    rmSync(videoPath, { force: true });
    env["VERIFY_VIDEO_PATH"] = videoPath;
  }

  const res = spawnSync(probe.command, probe.args, {
    encoding: "utf8",
    timeout: probe.timeoutMs ?? 30_000,
    maxBuffer: MAX_BODY_BYTES,
    env,
  });

  const screenshotSize = statSync(screenshotPath, { throwIfNoEntry: false })?.size ?? 0;
  const videoOK = !videoPath || (statSync(videoPath, { throwIfNoEntry: false })?.size ?? 0) > 0;
  const ok = res.error === undefined && res.status === 0 && screenshotSize > 0 && videoOK;
  const detail = ok
    ? `screenshot ${String(screenshotSize)} bytes`
    : res.error !== undefined
      ? res.error.message
      : res.status !== 0
        ? `browser command exited ${String(res.status)}`
        : !videoOK
          ? "missing or empty fresh video"
          : `missing or empty fresh screenshot at ${screenshotPath}`;

  return {
    featureId,
    probeName: probe.name,
    kind: probe.kind,
    status: ok ? "passed" : "failed",
    ok,
    durationMs: Date.now() - started,
    detail,
    artifactPath: screenshotPath,
    ...(videoPath && videoOK ? { videoPath } : {}),
  };
}

export async function runVerification(options: RunVerificationOptions): Promise<VerificationSummary> {
  const catalog = options.features ?? FEATURE_MAP;
  const selected = selectFeatures(catalog, options.featureIds ?? []);
  const dryRun = options.dryRun === true;
  const outDir = resolve(options.outDir);
  mkdirSync(outDir, { recursive: true });

  const results: ProbeResult[] = [];

  for (const feature of selected) {
    const safeFeatureId = assertSafeSegment(feature.id, "feature id");
    const featureDir = join(outDir, safeFeatureId);
    if (!dryRun) {
      rmSync(featureDir, { recursive: true, force: true });
      mkdirSync(featureDir, { recursive: true });
    }

    if (feature.probes.length === 0) {
      results.push({
        featureId: feature.id,
        probeName: "<no-probes>",
        kind: "cli",
        status: "failed",
        ok: false,
        durationMs: 0,
        detail: "feature declares zero probes",
      });
      continue;
    }

    for (const probe of feature.probes) {
      if (dryRun) {
        results.push({
          featureId: feature.id,
          probeName: probe.name,
          kind: probe.kind,
          status: "skipped",
          ok: false,
          durationMs: 0,
          detail: "dry-run (skipped execution)",
        });
        continue;
      }

      if (probe.kind === "http") {
        results.push(await runHttpProbe(feature.id, probe, options.baseUrl, featureDir));
      } else if (probe.kind === "cli") {
        results.push(runCliProbe(feature.id, probe, featureDir));
      } else {
        results.push(runBrowserProbe(feature.id, probe, options.baseUrl, featureDir, options.record === true));
      }
    }

    if (!dryRun) {
      for (const artifact of feature.artifacts) {
        if (!artifact.required) continue;
        const safeArtifact = assertSafeSegment(artifact.name, "artifact name");
        const artifactPath = join(featureDir, safeArtifact);
        if ((statSync(artifactPath, { throwIfNoEntry: false })?.size ?? 0) === 0) {
          results.push({
            featureId: feature.id,
            probeName: `artifact:${artifact.name}`,
            kind: "cli",
            status: "failed",
            ok: false,
            durationMs: 0,
            detail: `required ${artifact.kind} artifact missing or empty: ${artifactPath}`,
            artifactPath,
          });
        }
      }
    }
  }

  const passed = results.filter((r) => r.status === "passed").length;
  const failed = results.filter((r) => r.status === "failed").length;
  const skipped = results.filter((r) => r.status === "skipped").length;
  const summary: VerificationSummary = {
    generatedAt: new Date().toISOString(),
    baseUrl: sanitizeUrl(options.baseUrl),
    dryRun,
    total: results.length,
    passed,
    failed,
    skipped,
    results,
  };

  // Never let a dry-run overwrite a real verification summary.
  const summaryName = dryRun ? "dry-run-summary.json" : "summary.json";
  writeFileSync(join(outDir, summaryName), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  return summary;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--list")) {
    for (const feature of FEATURE_MAP) {
      console.log(`${feature.id}\t${feature.title}\t(${String(feature.probes.length)} probes)`);
    }
    return;
  }

  const featureIds: string[] = [];
  let baseUrl = process.env["VERIFY_BASE_URL"] ?? "http://127.0.0.1:3000";
  let outDir = ".verify-artifacts";
  let dryRun = false;

  for (const arg of args) {
    if (arg.startsWith("--feature=")) {
      featureIds.push(arg.slice("--feature=".length));
    } else if (arg.startsWith("--base-url=")) {
      baseUrl = arg.slice("--base-url=".length);
    } else if (arg.startsWith("--out=")) {
      outDir = arg.slice("--out=".length);
    } else if (arg === "--dry-run") {
      dryRun = true;
    }
  }

  const beforeUrl = args.find((arg) => arg.startsWith("--before-url="))?.slice("--before-url=".length);
  const options = { featureIds, dryRun, record: args.includes("--record") };
  const before = beforeUrl
    ? await runVerification({ ...options, baseUrl: beforeUrl, outDir: join(outDir, "before") })
    : undefined;
  const summary = await runVerification({ ...options, baseUrl, outDir: before ? join(outDir, "after") : outDir });
  if (before) {
    const comparisons = summary.results.map(({ featureId, probeName, kind, status }) => {
      const previous = before.results.find(
        (r) => r.featureId === featureId && r.probeName === probeName && r.kind === kind,
      );
      const verdict = comparisonVerdict(previous?.status, status);
      console.log(`${featureId}/${probeName}: ${verdict}`);
      return { featureId, probeName, kind, verdict };
    });
    const file = dryRun ? "dry-run-comparison.json" : "comparison.json";
    writeFileSync(join(outDir, file), JSON.stringify(comparisons, null, 2) + "\n");
    if (comparisons.some(({ verdict }) => verdict === "inconclusive")) process.exitCode = 1;
  }
  for (const result of summary.results) {
    const tag = result.status === "passed" ? "ok  " : result.status === "skipped" ? "SKIP" : "FAIL";
    console.log(`${tag}  ${result.featureId}/${result.probeName} (${result.kind}) — ${result.detail}`);
  }

  if (summary.failed > 0) {
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
