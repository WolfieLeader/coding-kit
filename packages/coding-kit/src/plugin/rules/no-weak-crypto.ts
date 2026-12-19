import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const CRYPTO_MODULES = new Set(["crypto", "node:crypto"]);
const WEAK_HASHES = new Set(["md4", "md5", "sha1", "sha-1", "ripemd160"]);
const WEAK_CIPHER_PATTERN = /(?:^|-)(?:ecb|des|rc2|rc4|bf)(?:$|-)/i;

function isWeakHashName(name: string | undefined): boolean {
  return name !== undefined && WEAK_HASHES.has(name.toLowerCase());
}

function getSubtleAlgorithmName(arg: AstNode | undefined): string | undefined {
  const direct = getStringValue(arg);
  if (direct !== undefined) return direct;
  const target = unwrapExpression(arg);
  if (target?.type !== "ObjectExpression") return undefined;
  const nameProp = getObjectProperty(target, "name");
  return isAstNode(nameProp?.value) ? getStringValue(nameProp.value) : undefined;
}

function isLiteralByteArray(arg: AstNode | undefined): boolean {
  const target = unwrapExpression(arg);
  if (target?.type !== "ArrayExpression") return false;
  const elements = target.elements ?? [];
  return elements.length > 0 && elements.every((el) => el !== null && unwrapExpression(el)?.type === "Literal");
}

function isStaticZeroOrLiteralIv(arg: AstNode | undefined): boolean {
  const target = unwrapExpression(arg);
  if (target === undefined) return false;
  if (getStringValue(target) !== undefined) return true;
  if (target.type === "NewExpression" && getIdentifierName(unwrapExpression(target.callee)) === "Uint8Array") {
    const first = unwrapExpression(target.arguments?.[0]);
    if (first?.type === "Literal" && typeof first.value === "number") return true;
    if (isLiteralByteArray(first)) return true;
  }
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    const objName =
      callee?.type === "MemberExpression" ? getIdentifierName(unwrapExpression(callee.object)) : undefined;
    const method = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : undefined;
    if (objName === "Buffer") {
      if (method === "alloc") return true;
      if (
        method === "from" &&
        (getStringValue(target.arguments?.[0]) !== undefined || isLiteralByteArray(target.arguments?.[0]))
      ) {
        return true;
      }
    }
    if (objName === "Uint8Array" && method === "from" && isLiteralByteArray(target.arguments?.[0])) {
      return true;
    }
  }
  return false;
}

function isSubtleCryptoObject(node: AstNode | null | undefined, subtleNames: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  const directName = getIdentifierName(target);
  if (directName !== undefined && subtleNames.has(directName)) return true;
  if (target.type !== "MemberExpression") return false;
  if (getMemberPropertyName(target) !== "subtle") return false;
  return isGlobalOrBareIdentifier(target.object, "crypto") || isGlobalOrBareIdentifier(target.object, "webcrypto");
}

export const noWeakCrypto: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow broken cryptographic primitives: MD5/SHA-1 hashes, ECB/DES/RC4 ciphers, deprecated `createCipher`, and static literal/zero IVs.",
    },
    messages: {
      weakHash:
        "`{{algorithm}}` is cryptographically broken. Use `sha256` or `sha512` for integrity hashes and `crypto.argon2` / `scrypt` for passwords.",
      weakCipher:
        "Cipher `{{algorithm}}` is insecure (ECB leaks patterns; DES/RC4 are broken). Use authenticated encryption such as `aes-256-gcm` or `chacha20-poly1305`.",
      deprecatedCreateCipher:
        "`createCipher()` derives keys unsafely without an IV. Use `createCipheriv('aes-256-gcm', key, randomBytes(12))`.",
      staticIv:
        "Reusing a static or zero-filled IV breaks confidentiality (and destroys authenticity in GCM/CTR). Generate a fresh random IV with `crypto.randomBytes()` per encryption.",
    },
    schema: [],
  },
  create(context) {
    const tracker = createModuleImportTracker(CRYPTO_MODULES);
    const subtleNames = new Set<string>();

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
        const src = getStringValue(node.source);
        if (src !== undefined && CRYPTO_MODULES.has(src)) {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportSpecifier" && getIdentifierName(spec.imported) === "subtle") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) subtleNames.add(local);
            }
          }
        }
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const args = node.arguments ?? [];
        const cryptoFn = tracker.resolveCallName(node.callee, context);

        if (cryptoFn === "createHash" || cryptoFn === "createHmac" || cryptoFn === "hash") {
          const algo = getStringValue(args[0]);
          if (isWeakHashName(algo)) {
            context.report({ node, messageId: "weakHash", data: { algorithm: algo ?? "" } });
          }
          return;
        }

        if (cryptoFn === "createCipher" || cryptoFn === "createDecipher") {
          context.report({ node, messageId: "deprecatedCreateCipher" });
          return;
        }

        if (cryptoFn === "createCipheriv") {
          const algo = getStringValue(args[0]);
          if (algo !== undefined && WEAK_CIPHER_PATTERN.test(algo)) {
            context.report({ node, messageId: "weakCipher", data: { algorithm: algo } });
            return;
          }
          if (isStaticZeroOrLiteralIv(args[2])) {
            context.report({ node: args[2] ?? node, messageId: "staticIv" });
          }
          return;
        }

        const callee = unwrapExpression(node.callee);
        if (
          callee?.type === "MemberExpression" &&
          getMemberPropertyName(callee) === "digest" &&
          isSubtleCryptoObject(callee.object, subtleNames)
        ) {
          const algo = getSubtleAlgorithmName(args[0]);
          if (isWeakHashName(algo)) {
            context.report({ node, messageId: "weakHash", data: { algorithm: algo ?? "" } });
          }
        }
      },
    };
  },
};
