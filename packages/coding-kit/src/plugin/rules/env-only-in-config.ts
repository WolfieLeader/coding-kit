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

function getEnvSource(node: AstNode): string | undefined {
  const prop = getMemberPropertyName(node);
  const obj = unwrapExpression(node.object);
  if (obj === undefined) return undefined;

  if (prop === "env") {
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
      return "import.meta.env";
    }
    return undefined;
  }

  // Catch Workers secret reads (`c.env.STRIPE_SECRET_KEY` / `ctx.env.API_TOKEN`) outside config boundaries.
  if (
    prop !== undefined &&
    WORKERS_SECRET_KEY_RE.test(prop) &&
    obj.type === "MemberExpression" &&
    getMemberPropertyName(obj) === "env"
  ) {
    const rootName = getIdentifierName(unwrapExpression(obj.object));
    if (rootName === "c" || rootName === "ctx" || rootName === "context") {
      return `${rootName}.env.${prop}`;
    }
  }

  return undefined;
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
    },
    schema: [],
  },
  create(context) {
    if (CONFIG_FILE_RE.test(context.filename ?? "")) {
      return {};
    }
    const envTracker = createModuleImportTracker(ENV_IMPORT_MODULES);
    const importedEnvNames = new Set<string>();

    return {
      ImportDeclaration(node) {
        envTracker.onImportDeclaration(node);
        const mod = unwrapExpression(node.source);
        const modName = mod?.type === "Literal" && typeof mod.value === "string" ? mod.value : undefined;
        if (modName === undefined || !ENV_IMPORT_MODULES.has(modName)) return;
        for (const spec of node.specifiers ?? []) {
          if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "env") {
            const local = getIdentifierName(spec.local);
            if (local !== undefined) importedEnvNames.add(local);
            context.report({ node: spec, messageId: "envAccess", data: { source: `${modName}.env` } });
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
                importedEnvNames.add(local);
                context.report({ node: prop, messageId: "envAccess", data: { source: "env" } });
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
              context.report({ node: prop, messageId: "envAccess", data: { source: "process.env" } });
              const local = isAstNode(prop.value) ? getIdentifierName(prop.value) : undefined;
              if (local !== undefined) importedEnvNames.add(local);
            }
          }
        }
      },
      MemberExpression(node) {
        if (isSpreadForwardingEnv(node)) return;
        const source = getEnvSource(node);
        if (source !== undefined) {
          context.report({
            node,
            messageId: "envAccess",
            data: { source },
          });
          return;
        }
        const objName = getIdentifierName(unwrapExpression(node.object));
        if (objName !== undefined && importedEnvNames.has(objName)) {
          context.report({ node, messageId: "envAccess", data: { source: objName } });
          return;
        }
        if (objName !== undefined && envTracker.namespaces.has(objName) && getMemberPropertyName(node) === "env") {
          context.report({ node, messageId: "envAccess", data: { source: `${objName}.env` } });
        }
      },
    };
  },
};
