import {
  findVariable,
  getIdentifierName,
  getObjectProperty,
  getPropertyName,
  importedName,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { originOf } from "../origin.ts";

/** Node's `vm` runs its first argument. Its docs: "The node:vm module is not a security mechanism." */
const RUNNERS = new Set([
  "compileFunction",
  "runInContext",
  "runInNewContext",
  "runInThisContext",
  "Script",
  "SourceTextModule",
]);
/** Their data can name a class or a function that runs while it is read. */
const LIVE_FORMATS = new Set(["node-serialize unserialize", "v8 deserialize"]);
/** libxmljs2 fills in the entities of a file with these, and an entity can name a file on the server. */
const ENTITY_OPTIONS = new Set(["noent", "replaceEntities"]);

/** The bytes in `Buffer.from(bytes)` and `new Uint8Array(bytes)`. */
function bytesIn(node: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const made = resolveConstExpr(node, context);
  return /^(?:Buffer\.from|new Uint8Array)\(/.test(context.sourceCode.getText(made)) ? made?.arguments?.[0] : node;
}

function isEval(options: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(options, context);
  const value = target?.type === "ObjectExpression" ? getObjectProperty(target, "eval")?.value : undefined;
  return isAstNode(value) && resolveStaticBoolean(value, context) === true;
}

export const noCodeFromInput: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse input that the server runs or loads: a request's value in `node:vm`, an `eval` worker, `import()`, `require()` or `v8.deserialize`, XML entities that name files, and Node's lenient HTTP parser.",
    },
    messages: {
      runsInput:
        "`{{name}}` runs what the request says with all rights of the server: `node:vm` is no sandbox. Parse the text and act on its parts, or run it in a separate process or service with no rights.",
      loadsInput:
        "The request picks the code that is loaded. Look the name up in a list of the modules you mean: `const load = PLUGINS[name]`.",
      trustsSender:
        "`{{name}}` trusts whoever wrote its bytes: they can build objects that the code does not expect, or crash it. Take JSON and check it with a schema.",
      followsEntities: "`{{name}}: true` puts in the files that the XML names, such as `/etc/passwd`. Leave it out.",
      lenientHttp:
        "`insecureHTTPParser` accepts requests that a proxy in front reads differently, so one visitor can hide a request in another's. Leave it out, and fix the client that needs it.",
    },
    schema: [],
  },
  create(context) {
    const checkRun = (node: AstNode): void => {
      const [first, second] = node.arguments ?? [];
      const { from = "", name = "" } = importedName(node.callee, context) ?? {};
      const source = from.replace(/^node:/, "");
      const runs = (source === "vm" && RUNNERS.has(name)) || (source === "worker_threads" && isEval(second, context));
      if (runs && originOf(first, context) === "request") {
        context.report({ node, messageId: "runsInput", data: { name } });
      }
      if (LIVE_FORMATS.has(`${source} ${name}`) && originOf(bytesIn(first, context), context) === "request") {
        context.report({ node, messageId: "trustsSender", data: { name } });
      }
    };
    const checkLoad = (node: AstNode, source: AstNode | null | undefined): void => {
      if (originOf(source, context) === "request") context.report({ node, messageId: "loadsInput" });
    };
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const isRequire =
          getIdentifierName(callee) === "require" && findVariable(callee ?? node, context) === undefined;
        if (isRequire) checkLoad(node, node.arguments?.[0]);
        else checkRun(node);
      },
      NewExpression: checkRun,
      ImportExpression(node) {
        checkLoad(node, node.source);
      },
      Property(node) {
        const name = getPropertyName(node.key, Boolean(node.computed)) ?? "";
        const isEntity = ENTITY_OPTIONS.has(name);
        if (!isEntity && name !== "insecureHTTPParser") return;
        if (!isAstNode(node.value) || resolveStaticBoolean(node.value, context) !== true) return;
        context.report({ node, messageId: isEntity ? "followsEntities" : "lenientHttp", data: { name } });
      },
    };
  },
};
