import {
  getIdentifierName,
  getMemberPropertyName,
  isGlobalOrBareIdentifier,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const ENV_HOSTS = ["process", "Bun", "Deno"] as const;
const CONFIG_FILE_RE = /(?:^|[\\/])[^\\/]+\.config\.[cm]?[tj]sx?$/i;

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
  if (getMemberPropertyName(node) !== "env") return undefined;

  const obj = unwrapExpression(node.object);
  if (obj === undefined) return undefined;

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
    return {
      MemberExpression(node) {
        if (isSpreadForwardingEnv(node)) return;
        const source = getEnvSource(node);
        if (source !== undefined) {
          context.report({
            node,
            messageId: "envAccess",
            data: { source },
          });
        }
      },
    };
  },
};
