import {
  createModuleImportTracker,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  importedName,
  isAllowedRelativePath,
  isAstNode,
  isGlobalOrBareIdentifier,
  isModuleNamed,
  isTestFile,
  isTransparentWrapper,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type RuleVisitor,
} from "../ast.ts";

const ENV_HOSTS = ["process", "Bun", "Deno"] as const;
const ENV_IMPORT_MODULES = new Set(["node:process", "process", "cloudflare:workers"]);
/** A test sets the environment of what it runs. `isTestFile` knows the other names. */
const TEST_DIR_RE = /(?:^|[\\/])__tests__[\\/]/i;
const E2E_FILE_RE = /\.e2e\.[cm]?[jt]sx?$/i;
const CONFIG_FILE_RE = /(?:^|[\\/])[^\\/]+\.config\.[cm]?[tj]sx?$/i;
const WORKERS_SECRET_KEY_RE = /(?:_SECRET|_TOKEN|_PASSWORD|_PRIVATE_KEY|_API_KEY|_SIGNING_KEY)$/;
const VITE_BUILTIN_ENV_KEYS = new Set(["MODE", "DEV", "PROD", "SSR", "BASE_URL"]);
/**
 * A binding that `secretsOnly` takes for a secret: `HMAC_KEY` and `SIGNER_KEY_PEM` too, and each one of a rotation,
 * `HMAC_KEY_A`, `API_TOKEN_2` and `API_TOKEN_OLD`. A `KEY_ID` is none.
 */
const SECRET_BINDING =
  /(?:^|_)(?:CREDENTIALS?|KEY|PASSWORD|PEM|SECRET|TOKEN)(?:_?V?\d+|_(?:[A-Z]|CURRENT|NEW|NEXT|OLD|PREV|PREVIOUS|PRIMARY|SECONDARY))?$/;
/** `readConfig` from `../config.ts` or `../core/env.ts` is what takes the whole env. */
const CONFIG_MODULE = /(?:^|[/.-])(?:config|env)(?:\/[^/]+)?(?:\.[cm]?[jt]s)?$/;
const ASTRO_BUILTIN_ENV_KEYS = new Set([...VITE_BUILTIN_ENV_KEYS, "SITE", "ASSETS_PREFIX"]);
const ASTRO_ENV_SOURCES = new Set(["import.meta.env", "process.env", "node:process.env"]);
/**
 * What a shell, a terminal, the system or npm says about itself. A project's settings have no such value to check at
 * startup. `CI` is none of them: a project turns its own checks off with it.
 */
const MACHINE_ENV_KEY =
  /^(?:COLORTERM|DISPLAY|EDITOR|FORCE_COLOR|HOME|LANG|LC_\w+|LOGNAME|NO_COLOR|PWD|SHELL|SSH_(?:CLIENT|CONNECTION|TTY)|STY|TE?MP|TERM|TERM_PROGRAM|TERM_PROGRAM_VERSION|TMPDIR|TMUX|USER|VISUAL|WAYLAND_DISPLAY|XDG_\w+|ZDOTDIR|npm_(?:config_user_agent|execpath|lifecycle_event))$/;
/** Windows takes their names in any case: `windir`, `Path` and `PATH`. */
const WINDOWS_ENV_KEY =
  /^(?:APPDATA|COMSPEC|LOCALAPPDATA|PATH|PATHEXT|PROGRAMDATA|PROGRAMFILES(?:\(X86\))?|SYSTEMROOT|USERPROFILE|WINDIR|WSL_DISTRO_NAME|WT_SESSION)$/i;
/** Bundlers replace these where they stand, so they can't move to a config module. */
const REPLACED_ENV_KEY = /^(?:NODE_ENV|NEXT_RUNTIME)$/;
const WORKERS_CONTEXT_NAMES = new Set(["c", "ctx", "context"]);

function isSpreadForwardingEnv(node: AstNode): boolean {
  let parent = node.parent;
  while (parent != null && isTransparentWrapper(parent)) parent = parent.parent;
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
    const read = node.parent?.type === "MemberExpression" ? (getMemberPropertyName(node.parent) ?? "") : "";
    if ([REPLACED_ENV_KEY, MACHINE_ENV_KEY, WINDOWS_ENV_KEY].some((keys) => keys.test(read))) return undefined;
    for (const host of ENV_HOSTS) {
      if (isGlobalOrBareIdentifier(obj, host)) {
        return `${host}.env`;
      }
    }

    if (isImportMeta(obj)) {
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

/** `import.meta` in `const { env } = import.meta`. */
function isImportMeta(node: AstNode | undefined): boolean {
  return node?.type === "MetaProperty" && getIdentifierName(node.meta) === "import";
}

/** `{ DEV, MODE }`: what the bundler fills in. */
function takesOnly(pattern: unknown, keys: ReadonlySet<string>): boolean {
  if (!isAstNode(pattern) || pattern.type !== "ObjectPattern") return false;
  return (pattern.properties ?? []).every((prop) => keys.has(getPropertyName(prop.key, prop.computed === true) ?? ""));
}

/**
 * What `secretsOnly` reports, for a Worker: its env holds every secret beside plain bindings such as a database, so a
 * file may read one binding by name, and hand the whole on only to the modules that read its secrets.
 */
function checkSecrets(context: RuleContext, forwardingModules: readonly string[]): RuleVisitor {
  const report = (node: AstNode, source: string): void => {
    context.report({ node, messageId: "envAccess", data: { source } });
  };
  const workersEnvBindings = new Set<string>();
  /** `c.env`, and the `env` of `cloudflare:workers` or a handler's parameter. */
  const envName = (raw: AstNode | null | undefined): string | undefined => {
    const node = unwrapExpression(raw);
    if (node === undefined) return undefined;
    const root = isWorkersEnvMember(node);
    if (root !== undefined) return `${root}.env`;
    const isProcess = getMemberPropertyName(node) === "env" && isGlobalOrBareIdentifier(node.object, "process");
    if (isProcess) return "process.env";
    const id = getIdentifierName(node);
    return id === "env" || (id !== undefined && workersEnvBindings.has(id)) ? id : undefined;
  };
  const checkPattern = (pattern: AstNode, source: string): void => {
    for (const prop of pattern.properties ?? []) {
      const key = getPropertyName(prop.key, prop.computed === true);
      if (prop.type === "RestElement" || key === undefined) report(prop, source);
      else if (SECRET_BINDING.test(key)) report(prop, `${source}.${key}`);
    }
  };
  const mayTakeEnv = (callee: AstNode | null | undefined): boolean => {
    const from = importedName(callee, context)?.from ?? "";
    return CONFIG_MODULE.test(from) || forwardingModules.some((wanted) => isModuleNamed(from, wanted));
  };
  /** Whether `c.env` or `cloudflare:workers`'s `env` is read by name, taken apart, or given to the config module. */
  const isTakenApart = (env: AstNode): boolean => {
    let whole = env;
    while (whole.parent != null && isTransparentWrapper(whole.parent)) whole = whole.parent;
    const { parent } = whole;
    if (parent?.type === "TSTypeQuery") return true;
    if (parent?.type === "MemberExpression") return parent.object === whole;
    if (parent?.type === "CallExpression" || parent?.type === "NewExpression") {
      return parent.callee !== whole && mayTakeEnv(parent.callee);
    }
    return (parent?.type === "VariableDeclarator" ? parent.id : parent?.left)?.type === "ObjectPattern";
  };
  return {
    ImportDeclaration(node) {
      if (node.importKind === "type") return;
      const mod = unwrapExpression(node.source);
      if (mod?.type !== "Literal" || mod.value !== "cloudflare:workers") return;
      for (const spec of node.specifiers ?? []) {
        if (spec.importKind === "type") continue;
        if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "env" && isAstNode(spec.local)) {
          const local = getIdentifierName(spec.local);
          if (local !== undefined) workersEnvBindings.add(local);
          for (const { identifier } of findVariable(spec.local, context)?.references ?? []) {
            if (identifier !== spec.local && !isTakenApart(identifier)) {
              report(identifier, local ?? "env");
            }
          }
        }
      }
    },
    MemberExpression(node) {
      if (isWorkersEnvMember(node) !== undefined && !isTakenApart(node)) report(node, envName(node) ?? "");
      const source = envName(node.object);
      if (source === undefined || writesEnv(unwrapExpression(node.object) ?? node)) return;
      const key = getMemberPropertyName(node);
      if (key === undefined) report(node, `${source}[...]`);
      else if (SECRET_BINDING.test(key)) report(node, `${source}.${key}`);
    },
    VariableDeclarator(node) {
      const source = envName(node.init);
      if (source !== undefined && node.id?.type === "ObjectPattern") checkPattern(node.id, source);
    },
    AssignmentExpression(node) {
      const source = envName(node.right);
      if (source !== undefined && node.left?.type === "ObjectPattern") checkPattern(node.left, source);
    },
  };
}

interface EnvOnlyInConfigOptions {
  readonly astro?: boolean;
  readonly secretsOnly?: boolean;
  /** The config modules, for a project that turns the rule on by itself. `paths.config` does the same in the kit's config. */
  readonly allowPaths?: readonly string[];
  /** Modules that `secretsOnly` lets take the whole env, beside the config module: `core/crypto` for `../core/crypto.ts`. */
  readonly envForwardingModules?: readonly string[];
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
        properties: {
          astro: { type: "boolean" },
          secretsOnly: { type: "boolean" },
          allowPaths: { type: "array", items: { type: "string" } },
          envForwardingModules: { type: "array", items: { type: "string", minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    if (
      CONFIG_FILE_RE.test(context.filename) ||
      TEST_DIR_RE.test(context.filename) ||
      E2E_FILE_RE.test(context.filename) ||
      isTestFile(context)
    ) {
      return {};
    }
    const opts = (context.options?.[0] ?? {}) as EnvOnlyInConfigOptions;
    const allowPaths = opts.allowPaths ?? [];
    if (allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths)) return {};
    if (opts.secretsOnly === true) return checkSecrets(context, opts.envForwardingModules ?? []);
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
        const init = unwrapExpression(node.init);
        if (node.id?.type === "ObjectPattern") {
          // `const { env } = process`, `= proc` after an import, and `= require("node:process")`.
          const initName = getIdentifierName(init);
          const owner =
            (isImportMeta(init) ? "import.meta" : undefined) ??
            ENV_HOSTS.find((host) => isGlobalOrBareIdentifier(init, host)) ??
            (envTracker.namespaces.has(initName ?? "") ? initName : undefined);
          for (const prop of node.id.properties ?? []) {
            if (prop.type !== "Property" || getPropertyName(prop.key, Boolean(prop.computed)) !== "env") continue;
            const local = isAstNode(prop.value) ? getIdentifierName(prop.value) : undefined;
            const isLoaded = envTracker.named.size > beforeNamedSize && envTracker.named.get(local ?? "") === "env";
            if (owner === undefined && !isLoaded) continue;
            if (owner === "import.meta" && takesOnly(prop.value, builtinKeys)) continue;
            const source = owner === undefined ? "env" : `${owner}.env`;
            context.report({ node: prop, messageId: messageIdFor(source), data: { source } });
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
      AssignmentExpression(node) {
        // `({ API_SECRET: secret } = c.env)`.
        const right = unwrapExpression(node.right);
        const workersRoot = right === undefined ? undefined : isWorkersEnvMember(right);
        if (workersRoot === undefined || node.left?.type !== "ObjectPattern") return;
        reportWorkersEnvDestructuring(node.left, workersRoot, (target, source) => {
          context.report({ node: target, messageId: messageIdFor(source), data: { source } });
        });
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
