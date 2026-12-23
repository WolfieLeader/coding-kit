import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  isAstNode,
  isGlobalOrBareIdentifier,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const ENV_HOSTS = ["process", "Bun", "Deno"] as const;
const ENV_IMPORT_MODULES = new Set(["node:process", "process", "cloudflare:workers"]);
const CONFIG_FILE_RE = /(?:^|[\\/])[^\\/]+\.config\.[cm]?[tj]sx?$/i;
const WORKERS_SECRET_KEY_RE = /(?:_SECRET|_TOKEN|_PASSWORD|_PRIVATE_KEY|_API_KEY|_SIGNING_KEY)$/;
const VITE_BUILTIN_ENV_KEYS = new Set(["MODE", "DEV", "PROD", "SSR", "BASE_URL"]);
const ASTRO_BUILTIN_ENV_KEYS = new Set([...VITE_BUILTIN_ENV_KEYS, "SITE", "ASSETS_PREFIX"]);
const ASTRO_ENV_SOURCES = new Set(["import.meta.env", "process.env", "node:process.env"]);
/** What a shell or a terminal says about itself. A project's settings have no such value to check at startup. */
const MACHINE_ENV_KEY =
  /^(?:COLORTERM|EDITOR|FORCE_COLOR|HOME|LANG|LC_\w+|LOGNAME|NO_COLOR|PATH|SHELL|STY|TERM|TERM_PROGRAM|TERM_PROGRAM_VERSION|TMPDIR|TMUX|USER|USERPROFILE|VISUAL|WT_SESSION|XDG_\w+|ZDOTDIR)$/;
const WORKERS_CONTEXT_NAMES = new Set(["c", "ctx", "context"]);

function isSpreadForwardingEnv(node: AstNode): boolean {
  let parent = node.parent;
  while (
    parent !== null &&
    parent !== undefined &&
    (parent.type === "ParenthesizedExpression" ||
      parent.type === "TSAsExpression" ||
      parent.type === "TSSatisfiesExpression")
  ) {
    parent = parent.parent;
  }
  return parent?.type === "SpreadElement";
}

/** `delete process.env.TOKEN` or `process.env.PORT = port`: hands a value to child processes, and reads none. */
function writesEnv(env: AstNode): boolean {
  const variable = env.parent;
  const user = variable?.type === "MemberExpression" ? variable.parent : undefined;
  if (user?.type === "UnaryExpression") return user.operator === "delete";
  return user?.type === "AssignmentExpression" && user.operator === "=" && user.left === variable;
}

function isWorkersEnvMember(node: AstNode): string | undefined {
  if (node.type !== "MemberExpression" || getMemberPropertyName(node) !== "env") return undefined;
  const rootName = getIdentifierName(unwrapExpression(node.object));
  return rootName !== undefined && WORKERS_CONTEXT_NAMES.has(rootName) ? rootName : undefined;
}

function getEnvSource(node: AstNode, builtinKeys: ReadonlySet<string>): string | undefined {
  const prop = getMemberPropertyName(node);
  const obj = unwrapExpression(node.object);
  if (obj === undefined) return undefined;

  if (prop === "env") {
    // Bundlers replace `process.env.NODE_ENV` where it stands, so it can't move to a config module.
    const read = node.parent?.type === "MemberExpression" ? getMemberPropertyName(node.parent) : undefined;
    if (read === "NODE_ENV" || MACHINE_ENV_KEY.test(read ?? "")) return undefined;
    for (const host of ENV_HOSTS) {
      if (isGlobalOrBareIdentifier(obj, host)) {
        return `${host}.env`;
      }
    }

    if (
      obj.type === "MetaProperty" &&
      getIdentifierName(obj.meta) === "import" &&
      getIdentifierName(obj.property) === "meta"
    ) {
      // Allow Vite's built-in compile-time flags (`import.meta.env.DEV`, `.PROD`, `.MODE`, `.SSR`, `.BASE_URL`).
      const parent = node.parent;
      if (parent?.type === "MemberExpression" && unwrapExpression(parent.object) === node) {
        const accessedKey = getMemberPropertyName(parent);
        if (accessedKey !== undefined && builtinKeys.has(accessedKey)) {
          return undefined;
        }
      }
      return "import.meta.env";
    }
    return undefined;
  }

  // Catch Workers secret reads (`c.env.STRIPE_SECRET_KEY`) and dynamic `c.env[key]` outside config boundaries.
  const workersRoot = isWorkersEnvMember(obj);
  if (workersRoot !== undefined) {
    if (prop === undefined && node.computed === true) {
      return `${workersRoot}.env[...]`;
    }
    if (prop !== undefined && WORKERS_SECRET_KEY_RE.test(prop)) {
      return `${workersRoot}.env.${prop}`;
    }
  }

  return undefined;
}

function reportWorkersEnvDestructuring(
  pattern: AstNode,
  workersRoot: string,
  report: (node: AstNode, source: string) => void,
): void {
  for (const prop of pattern.properties ?? []) {
    if (prop.type === "RestElement") {
      report(prop, `${workersRoot}.env`);
    } else if (prop.type === "Property") {
      const key = getPropertyName(prop.key, Boolean(prop.computed));
      if (key !== undefined && WORKERS_SECRET_KEY_RE.test(key)) {
        report(prop, `${workersRoot}.env.${key}`);
      }
    }
  }
}

export const envOnlyInConfig: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow reading environment variables outside the dedicated configuration module.",
    },
    messages: {
      envAccess:
        "Do not read '{{source}}' directly outside the configuration module; parse and export typed config in a dedicated config module and lift this rule there via `paths.config` or `override()`.",
      astroEnvAccess:
        "Do not read '{{source}}' in Astro code: Astro writes `import.meta.env` values into the build output. Declare the variable with `envField` under `env.schema` in the Astro config and import it from `astro:env/server` (secrets stay out of the bundle) or `astro:env/client`.",
    },
    schema: [
      {
        type: "object",
        properties: { astro: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    if (CONFIG_FILE_RE.test(context.filename ?? "")) {
      return {};
    }
    const opts = (context.options?.[0] ?? {}) as { readonly astro?: boolean };
    const astro = opts.astro === true;
    // Workers bindings (`cloudflare:workers`, `c.env`) are not strings, so `astro:env` cannot replace them.
    const messageIdFor = (source: string): "astroEnvAccess" | "envAccess" =>
      astro && ASTRO_ENV_SOURCES.has(source) ? "astroEnvAccess" : "envAccess";
    const builtinKeys = astro ? ASTRO_BUILTIN_ENV_KEYS : VITE_BUILTIN_ENV_KEYS;
    const envTracker = createModuleImportTracker(ENV_IMPORT_MODULES);

    return {
      ImportDeclaration(node) {
        envTracker.onImportDeclaration(node);
        const mod = unwrapExpression(node.source);
        const modName = mod?.type === "Literal" && typeof mod.value === "string" ? mod.value : undefined;
        if (modName === undefined || !ENV_IMPORT_MODULES.has(modName)) return;
        for (const spec of node.specifiers ?? []) {
          if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "env") {
            // Report once at the import binding rather than flooding every subsequent `env.X` read.
            const source = `${modName}.env`;
            context.report({ node: spec, messageId: messageIdFor(source), data: { source } });
          }
        }
      },
      TSImportEqualsDeclaration(node) {
        envTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        const beforeNamedSize = envTracker.named.size;
        envTracker.onVariableDeclarator(node);
        if (envTracker.named.size > beforeNamedSize && node.id?.type === "ObjectPattern") {
          for (const prop of node.id.properties ?? []) {
            if (prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed)) === "env") {
              const local = isAstNode(prop.value) ? getIdentifierName(prop.value) : undefined;
              if (local !== undefined && envTracker.named.get(local) === "env") {
                context.report({ node: prop, messageId: messageIdFor("env"), data: { source: "env" } });
              }
            }
          }
        }
        // Catch `const { env } = process`
        const init = unwrapExpression(node.init);
        if (
          node.id?.type === "ObjectPattern" &&
          init !== undefined &&
          (ENV_HOSTS.some((host) => isGlobalOrBareIdentifier(init, host)) ||
            (init.type === "Identifier" && envTracker.namespaces.has(getIdentifierName(init) ?? "")))
        ) {
          for (const prop of node.id.properties ?? []) {
            if (prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed)) === "env") {
              context.report({ node: prop, messageId: messageIdFor("process.env"), data: { source: "process.env" } });
            }
          }
        }
        // Catch `const { API_SECRET, ...rest } = c.env` on Workers contexts
        if (node.id?.type === "ObjectPattern" && init !== undefined) {
          const workersRoot = isWorkersEnvMember(init);
          if (workersRoot !== undefined) {
            reportWorkersEnvDestructuring(node.id, workersRoot, (target, source) => {
              context.report({ node: target, messageId: messageIdFor(source), data: { source } });
            });
          }
        }
      },
      MemberExpression(node) {
        if (isSpreadForwardingEnv(node) || writesEnv(node)) return;
        const source = getEnvSource(node, builtinKeys);
        if (source !== undefined) {
          context.report({
            node,
            messageId: messageIdFor(source),
            data: { source },
          });
          return;
        }
        const objName = getIdentifierName(unwrapExpression(node.object));
        if (objName !== undefined && envTracker.namespaces.has(objName) && getMemberPropertyName(node) === "env") {
          const namespaceSource = `${objName}.env`;
          context.report({ node, messageId: messageIdFor(namespaceSource), data: { source: namespaceSource } });
        }
      },
    };
  },
};
