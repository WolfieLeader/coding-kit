import fs from "node:fs";
import path from "node:path";

import type { RuleModule } from "../ast.ts";

interface RequireRouteSecurityTestOptions {
  /** Directory segment identifying route modules (e.g. `"src/routes"`). */
  readonly routesDir?: string;
  /** Directory segment where sibling/mirrored security tests live (defaults to same directory or `tests/security`). */
  readonly testsDir?: string;
  /** File suffix for security tests (defaults to `".security.test.ts"`). */
  readonly testSuffix?: string;
}

export const requireRouteSecurityTest: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every route module under a configured routes directory to have a corresponding security test file (authn/authz/IDOR/injection coverage).",
    },
    messages: {
      missingSecurityTest:
        "Route module `{{routeFile}}` has no matching security test (`{{expected}}`). Add an authn/authz/input-validation security test before shipping this route.",
    },
    schema: [
      {
        type: "object",
        properties: {
          routesDir: { type: "string", minLength: 1 },
          testsDir: { type: "string", minLength: 1 },
          testSuffix: { type: "string", minLength: 1 },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const filename = context.filename;
    if (filename === "" || filename === "<input>" || /\.(?:test|spec)\.[cm]?[tj]sx?$/i.test(filename)) {
      return {};
    }

    const options = (context.options?.[0] ?? {}) as RequireRouteSecurityTestOptions;
    const routesDir = (options.routesDir ?? "src/routes").replaceAll("\\", "/").replace(/^\/|\/$/g, "");
    const testSuffix = options.testSuffix ?? ".security.test.ts";
    const normalized = filename.replaceAll("\\", "/");
    const marker = `/${routesDir}/`;
    const idx = normalized.indexOf(marker);
    if (idx === -1) return {};

    const relRoute = normalized.slice(idx + marker.length);
    const baseName = relRoute.replace(/\.[cm]?[tj]sx?$/i, "");
    if (baseName === "index" || baseName.endsWith("/index")) return {};

    const rootPrefix = normalized.slice(0, idx);
    const ownFolder = path.dirname(filename);
    const testFile = `${path.basename(baseName)}${testSuffix}`;
    const candidates: string[] = [path.join(ownFolder, testFile), path.join(ownFolder, "tests", testFile)];
    if (options.testsDir !== undefined) {
      const cleanTestsDir = options.testsDir.replaceAll("\\", "/").replace(/^\/|\/$/g, "");
      candidates.push(path.join(rootPrefix, cleanTestsDir, `${baseName}${testSuffix}`));
    } else {
      candidates.push(path.join(rootPrefix, "tests", "security", `${baseName}${testSuffix}`));
    }

    return {
      Program(node) {
        const exists = candidates.some((candidate) => fs.existsSync(candidate));
        if (!exists) {
          context.report({
            node,
            messageId: "missingSecurityTest",
            data: {
              routeFile: relRoute,
              expected: `${baseName}${testSuffix}`,
            },
          });
        }
      },
    };
  },
};
