import {
  getObjectProperty,
  isAstNode,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { builtText } from "./no-raw-sql-sinks.ts";

/** Tags and methods that hand their text to Postgres. */
const SQL_TAGS = new Set(["$executeRaw", "$queryRaw", "sql"]);
const SINKS = new Set([
  "$executeRawUnsafe",
  "$queryRawUnsafe",
  "exec",
  "execute",
  "prepare",
  "query",
  "queryTyped",
  "raw",
  "unsafe",
]);
/** Stands for a part of the text that this file doesn't show. */
const PART = "?";
/** Strip SQL comments in linear time without touching `--` or `/*` inside single-quoted literals. */
function stripSqlComments(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'") {
          if (text[j + 1] === "'") j += 2;
          else {
            j += 1;
            break;
          }
        } else j += 1;
      }
      out += text.slice(i, j);
      i = j;
    } else if (ch === "-" && next === "-") {
      const nl = text.indexOf("\n", i + 2);
      out += " ";
      i = nl === -1 ? text.length : nl;
    } else if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      out += " ";
      i = end === -1 ? text.length : end + 2;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/** Resolve static booleans such as `${false}` in SQL templates so `set_config(..., ${false})` is seen. */
function partText(node: AstNode, context: RuleContext): string {
  const bool = resolveStaticBoolean(node, context);
  return bool === undefined ? PART : String(bool);
}

/** What stays with the connection when the transaction is over, by the message for it. */
const SESSION_STATE: readonly (readonly [string, RegExp])[] = [
  [
    "sessionSetting",
    /(?:^|;)\s*SET\s+(?!(?:LOCAL|TRANSACTION|CONSTRAINTS)\b)(?:(?:SESSION|ROLE|TIME\s+ZONE)\b|["\w.?]+\s*(?:=|TO\b))/i,
  ],
  // It takes back what the next client of this connection set, or what the pool sets for all of them.
  ["sessionReset", /(?:^|;)\s*RESET\s+["\w?]/i],
  [
    "sessionConfig",
    /\bset_config\s*\((?:[^()']|'[^']*'|\([^()]*\))*,\s*(?:(?:false|'f(?:alse)?')(?:\s*::\s*bool(?:ean)?)?|CAST\s*\(\s*false\s+AS\s+bool(?:ean)?\s*\))\s*\)/i,
  ],
  ["sessionLock", /\bpg_(?:try_)?advisory_(?:un)?lock(?:_shared|_all)?\s*\(/i],
  // `ON COMMIT DROP` ends it with the transaction.
  [
    "sessionTable",
    /(?:^|;)\s*CREATE\s+(?:LOCAL\s+|GLOBAL\s+)?TEMP(?:ORARY)?\s+(?:TABLE|VIEW|SEQUENCE)\b(?![^;]+\bON\s+COMMIT\s+DROP\b)/i,
  ],
  ["sessionStatement", /(?:^|;)\s*(?:PREPARE\s+(?!TRANSACTION\b)["\w?]+(?:\s*\(|\s+AS\b)|DEALLOCATE\s+["\w?])/i],
  ["sessionListen", /(?:^|;)\s*(?:UN)?LISTEN\s+["\w*?]/i],
];

/** The text of `client.query(text)` and `client.query({ text })`. */
function queryText(query: AstNode | undefined, context: RuleContext): string {
  const given = resolveConstExpr(query, context);
  const text = given?.type === "ObjectExpression" ? getObjectProperty(given, "text")?.value : given;
  return isAstNode(text) ? builtText(text, context, partText) : "";
}

export const noPooledSessionState: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse Postgres state that belongs to a session, which a transaction pooler such as PgBouncer hands to the next client: `SET` without `LOCAL`, `set_config(…, false)`, `RESET`, session advisory locks, temporary tables, `PREPARE` and `LISTEN`.",
    },
    messages: {
      sessionSetting:
        "A transaction pooler gives this connection to another client next, and the setting stays on it. Use `SET LOCAL` inside a transaction.",
      sessionConfig:
        "`set_config(…, false)` stays on the connection, which a transaction pooler gives to another client next. Pass `true` inside a transaction.",
      sessionReset:
        "A transaction pooler gives this connection to another client next, so `RESET` changes the settings of whoever has it now. Use `SET LOCAL`, which ends with the transaction and needs no `RESET`.",
      sessionTable:
        "A temporary table stays on the connection, which a transaction pooler gives to another client next: that one finds it, and this one may not. Add `ON COMMIT DROP`, inside a transaction.",
      sessionStatement:
        "A prepared statement belongs to the connection, which a transaction pooler gives to another client next. Let the driver prepare it, or run the query as it is.",
      sessionLock:
        "This lock belongs to the connection, which a transaction pooler gives to another client next, so nobody may unlock it. Use `pg_advisory_xact_lock()`, which ends with the transaction.",
      sessionListen:
        "`LISTEN` belongs to the connection, and a transaction pooler doesn't keep one for you, so the messages never arrive. Use a direct connection, or a queue.",
    },
    schema: [],
  },
  create(context) {
    const check = (node: AstNode, text: string): void => {
      const statement = stripSqlComments(text);
      for (const [messageId, pattern] of SESSION_STATE) {
        if (pattern.test(statement)) context.report({ node, messageId });
      }
    };

    return {
      TaggedTemplateExpression(node) {
        if (isAstNode(node.quasi) && SQL_TAGS.has(nameOf(node.tag) ?? "")) {
          check(node, builtText(node.quasi, context, partText));
        }
      },
      CallExpression(node) {
        if (SINKS.has(nameOf(node.callee) ?? "")) check(node, queryText(node.arguments?.[0], context));
      },
    };
  },
};
