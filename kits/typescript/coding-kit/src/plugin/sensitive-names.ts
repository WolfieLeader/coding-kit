import { splitWords } from "./ast.ts";

// A name is read as words, so `authToken`, `auth_token` and `auth-token` are one name. The Go kit's package
// internal/sensitive holds the same lists, and invariants/safe-logs.md and telemetry-keys.md the cases that both
// must agree on.

/** What a name ends in when it holds a secret: one word, or two words written as one. */
const SECRETS = new Set([
  "password",
  "passwd",
  "passphrase",
  "secret",
  "token",
  "accesstoken",
  "refreshtoken",
  "sessiontoken",
  "clientsecret",
  "apikey",
  "privatekey",
  "secretkey",
  "signingkey",
  "encryptionkey",
  "authorization",
  "bearer",
  "jwt",
  "cookie",
  "setcookie",
  "creditcard",
  "cardnumber",
  "cvv",
  "ssn",
]);

/** What a name ends in when it holds personal data, or a URL whose query can hold a secret. */
const PERSONAL = new Set([
  "email",
  "phone",
  "iban",
  "dob",
  "birthdate",
  "ipaddress",
  "clientip",
  "remoteip",
  "userip",
  "clientaddress",
  "urlfull",
  "urlquery",
  "httpurl",
  "fullurl",
  "rawurl",
]);

/** A last word that still means the data itself: `phone_number`, `token.value`. Any other makes it a fact about it. */
const SAME_DATA = new Set(["number", "address", "value", "raw"]);
/** A first word that leaves no secret in it: `has_password` says yes or no, and `hashed_email` is a hash. */
const HIDDEN = new Set(["has", "is", "hashed", "masked", "redacted", "encrypted"]);
/** The token of a page or of a language model opens nothing: `next_page_token`, `time_to_first_token`. */
const OPENS_NOTHING = new Set([
  "page",
  "next",
  "prev",
  "previous",
  "cursor",
  "continuation",
  "first",
  "last",
  "stop",
  "max",
  "per",
]);
/** `server.ip_address` is ours, and not a visitor's. */
const OWN_MACHINES = new Set(["server", "host", "node", "pod"]);

/** Where the listed name starts in `words`, or -1 when they don't end in one. */
function findName(words: readonly string[], names: ReadonlySet<string>): number {
  if (HIDDEN.has(words[0] ?? "")) return -1;
  for (let last = words.length - 1; last >= 0; last -= 1) {
    const word = words[last] ?? "";
    if (last > 0 && names.has(`${words[last - 1] ?? ""}${word}`)) return last - 1;
    if (names.has(word)) return last;
    if (!SAME_DATA.has(word)) return -1;
  }
  return -1;
}

/** Whether something with this name holds a secret: `auth_token` and `x-api-key` do, `token_count` doesn't. */
export function namesSecret(name: string): boolean {
  const words = splitWords(name);
  const at = findName(words, SECRETS);
  return at >= 0 && !(words[at] === "token" && OPENS_NOTHING.has(words[at - 1] ?? ""));
}

/** Whether something with this name holds a secret or personal data: `user.email` does, `email.verified` doesn't. */
export function namesPersonalData(name: string): boolean {
  const words = splitWords(name);
  if (words.join(" ") === "ip") return true;
  const at = findName(words, PERSONAL);
  return namesSecret(name) || (at >= 0 && !(words[at] === "ip" && OWN_MACHINES.has(words[at - 1] ?? "")));
}
