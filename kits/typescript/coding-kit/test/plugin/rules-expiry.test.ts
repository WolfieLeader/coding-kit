import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");

const TODAY = "2027-01-02";
const options = [{ today: TODAY }];
/** A disable comment with this reason. */
const disable = (reason: string): string => `// oxlint-disable-next-line no-console -- ${reason}\nconsole.log(1);`;
/** A disable comment whose reason is the comment above it. */
const below = (comment: string): string => `${comment}\n// oxlint-disable-next-line no-console\nconsole.log(1);`;

const TRIGGER = "remove after migration X completes";

tester.run("disable-needs-reason (an end date that still runs)", getRule("disable-needs-reason"), {
  valid: [
    `expires: 2027-01-20 (#42) ${TRIGGER}`,
    "temporary shim; expires: 2027-01-20 (#42) delete when legacy API drops",
    `expires: 2027-01-20 (example/orders#42) ${TRIGGER}`,
    `expires: 2027-01-20 (https://example.com/orders/issues/42) ${TRIGGER}`,
    `expires:2027-01-20, #42, ${TRIGGER}`,
    `expires: 2027-01-20 ${TRIGGER} (#42)`,
    "expires: 2027-01-20 remove once #42 lands",
    "expires: 2027-01-20. Remove once #42 lands",
    // Spelled in another way, it ends all the same.
    `expires = 2027-01-20 (#42) ${TRIGGER}`,
    `a shim whose expiry: 2027-01-20 (#42) ${TRIGGER}`,
    "expires: 2027-01-20 (#42) 移行が終わったら消す",
    // It holds until its day is over, and the last day it may name is 30 days ahead.
    `expires: ${TODAY} (#42) ${TRIGGER}`,
    `expires: 2027-02-01 (#42) ${TRIGGER}`,
  ]
    .flatMap((reason) => [disable(reason), below(`// ${reason}`)])
    .concat(
      below("// The old client sends no id; expires: 2027-01-20 (#42)\n// delete when the legacy API drops."),
      below("/*\n * The old client sends no id; expires: 2027-01-20 (#42)\n * delete when the legacy API drops.\n */"),
    )
    .map((code) => ({ code, options })),
  invalid: [],
});

tester.run("disable-needs-reason (a permanent exception)", getRule("disable-needs-reason"), {
  valid: [
    "the CLI prints its banner to stdout",
    "the session expires after 30 days, and the banner says so",
    "the token expires on 2020-01-01 in this fixture",
    "see #42, which was closed on 2020-01-01",
    // A header, and the option of a cookie.
    "the proxy needs Expires: 0 in the printed headers",
    "prints `expires: 0` as the library does",
    "prints { expires: 0 } as the library does",
    "prints cookie-expires: 0 as the library does",
    "clears the cookie with { path: '/', expires: 0 }",
    "matches { maxAge: 0, expires: new Date(0) }",
    "prints expires: Thu, 01 Jan 1970 00:00:00 GMT as sent",
    "the JWT payload is sub: 1, expires: 3600",
    "columns id: uuid, expires: timestamptz",
    "@param expires: seconds until the token ends",
    "before the inbox expires: 60 seconds to 30 days",
    // A number is no date, wherever it stands.
    "clears the cookie (expires: 0) before the redirect",
    "expires: 3600 is what the gateway sends",
    "a cached answer; expires: 30d in the fixture",
    "the proxy sends a dead cookie (expires: 0.)",
    "the token expires: 2000 ms after the login",
    // A name of the code, a flag, and prose.
    "the type says cookie.expires: undefined here",
    "passes --expires=2020-01-01 to the command",
    "Expires after the session, as the browser does",
    "expiry: the gateway checks it",
    "expires = now + ttl, as the library writes it",
    "the token expires 2020-01-01 in this fixture, see #42",
  ]
    .flatMap((reason) => [disable(reason), below(`// ${reason}`)])
    .concat(
      // Neither comment is the reason of the disable.
      below("// expires: 2020-01-01\n\n// The CLI prints its banner to stdout."),
      `// expires: 2020-01-01\n${disable("the CLI prints its banner to stdout")}`,
      "// expires: 2020-01-01\nconsole.log(1);",
      below("/**\n * @param id: the user\n * @param expires: seconds until the token ends\n */"),
      // What stands behind code is about that code.
      below("const ttl = 0; // expires: 2020-01-01 is the default of the library"),
      below("const ttl = 0; // expires: 2020-01-01 is the default\n// The CLI prints its banner to stdout."),
    )
    .map((code) => ({ code, options })),
  invalid: [],
});

tester.run("disable-needs-reason (an end date that has passed)", getRule("disable-needs-reason"), {
  valid: [],
  invalid: [
    ...[disable, (reason: string) => below(`// ${reason}`)].map((write, index) => ({
      code: write(`temporary shim; expires: 2027-01-01 (#42) ${TRIGGER}`),
      options,
      errors: [
        {
          messageId: "expiredDisable",
          data: { expires: "2027-01-01", line: String(index + 1), rest: `(#42) ${TRIGGER}`, maxDays: "30" },
        },
      ],
    })),
    {
      code: below("// The old client sends no id; expires: 2027-01-01 (#42)\n// delete when the legacy API drops."),
      options,
      errors: [
        {
          messageId: "expiredDisable",
          data: {
            expires: "2027-01-01",
            line: "3",
            rest: "(#42) delete when the legacy API drops.",
            maxDays: "30",
          },
        },
      ],
    },
    // A date in any case counts, and the clock is the real one without `today`.
    { code: disable(`Expires: 2027-01-01 (#42) ${TRIGGER}`), options, errors: [{ messageId: "expiredDisable" }] },
    { code: disable(`EXPIRES: 2020-01-01 (#42) ${TRIGGER}`), errors: [{ messageId: "expiredDisable" }] },
    {
      code: `/* eslint-disable no-console -- expires: 2027-01-01 (#42) ${TRIGGER} */\nconsole.log(1);\n/* eslint-enable no-console */`,
      options,
      errors: [{ messageId: "expiredDisable" }],
    },
  ],
});

tester.run("disable-needs-reason (an end date that is none)", getRule("disable-needs-reason"), {
  valid: [],
  invalid: ["2027-02-30", "2027-13-01", "2027/01/20", "2027-1-20", "20270120", "2027-01-20T00:00", "soon", "next-week"]
    .map((date) => ({
      code: disable(`expires: ${date} (#42) ${TRIGGER}`),
      options,
      errors: [{ messageId: "invalidExpiry", data: { expires: date } }],
    }))
    .concat({ code: disable("expires:"), options, errors: [{ messageId: "invalidExpiry", data: { expires: "" } }] }),
});

tester.run("disable-needs-reason (an end date alone)", getRule("disable-needs-reason"), {
  valid: [],
  invalid: [
    "expires: 2027-01-20",
    "expires: 2027-01-20 (#42)",
    "expires: 2027-01-20 (#42) later",
    `expires: 2027-01-20 ${TRIGGER}`,
    `expires: 2027-01-20 (orders#42) ${TRIGGER}`,
    `expires: 2027-01-20 (https://example.com) ${TRIGGER}`,
    // What stands before the date says why, and not what ends it.
    "the legacy API sends no id (#42); expires: 2027-01-20",
    // Without them nobody knows what an expired one waits for either.
    "expires: 2027-01-01",
  ].map((reason) => ({ code: disable(reason), options, errors: [{ messageId: "missingExpiryMetadata" }] })),
});

tester.run("disable-needs-reason (an end date in another spelling)", getRule("disable-needs-reason"), {
  valid: [],
  invalid: [
    ...["expires : 2026-12-01", "expires=2026-12-01", "expiry: 2026-12-01", "expires 2026-12-01"].flatMap((date) => [
      { code: disable(date), messageId: "missingExpiryMetadata" },
      { code: disable(`temporary shim; ${date}`), messageId: "missingExpiryMetadata" },
      { code: disable(`a shim that ${date} (#42) ${TRIGGER}`), messageId: "expiredDisable" },
      { code: below(`// ${date} (#42) ${TRIGGER}`), messageId: "expiredDisable" },
    ]),
    { code: disable("a shim that expires: 2026-12-01"), messageId: "missingExpiryMetadata" },
    { code: disable("Expires: soon"), messageId: "invalidExpiry" },
    { code: disable("Expires: 01-12-2026"), messageId: "invalidExpiry" },
    { code: disable("A shim. Expires: soon"), messageId: "invalidExpiry" },
    { code: disable("a shim (expires: soon)"), messageId: "invalidExpiry" },
    { code: disable(`expires: 30 days (#42) ${TRIGGER}`), messageId: "invalidExpiry" },
    { code: disable("a shim that expires: 2026/12/01"), messageId: "invalidExpiry" },
    { code: disable(`a shim for the old expiry expires: 2026-12-01 (#42) ${TRIGGER}`), messageId: "expiredDisable" },
    // The first one is about a cookie.
    { code: disable(`sends expires: 0; expires: 2026-12-01 (#42) ${TRIGGER}`), messageId: "expiredDisable" },
  ].map(({ code, messageId }) => ({ code, options, errors: [{ messageId }] })),
});

const inMarch = disable(`expires: 2027-03-01 (#42) ${TRIGGER}`);
tester.run("disable-needs-reason (an end date that is far off)", getRule("disable-needs-reason"), {
  valid: [{ code: inMarch, options: [{ today: TODAY, maxExpiryDays: 60 }] }],
  invalid: [
    {
      code: inMarch,
      options,
      errors: [{ messageId: "expiryTooFar", data: { expires: "2027-03-01", maxDays: "30" } }],
    },
    {
      code: disable(`expires: 2027-02-02 (#42) ${TRIGGER}`),
      options,
      errors: [{ messageId: "expiryTooFar", data: { expires: "2027-02-02", maxDays: "30" } }],
    },
    {
      code: disable(`expires: 2027-01-20 (#42) ${TRIGGER}`),
      options: [{ today: TODAY, maxExpiryDays: 7 }],
      errors: [{ messageId: "expiryTooFar", data: { expires: "2027-01-20", maxDays: "7" } }],
    },
  ],
});
