import { expect, it } from "vitest";

import { LOCKED_DISABLE_RULES } from "../../kits/repo/verify/verify.ts";
import { LOCKED_KIT_RULES } from "../../kits/typescript/coding-kit/src/oxlint/effective-config.ts";
import { DEFAULT_LOCKED_RULES } from "../../kits/typescript/coding-kit/src/plugin/rules/disable-needs-reason.ts";

// `verify.ts` is copied into other repositories without the package, so each keeps a list of its own.
it("locks the same rules against an inline disable in the lint rule and in verify", () => {
  expect(LOCKED_DISABLE_RULES.toSorted()).toEqual(DEFAULT_LOCKED_RULES.toSorted());
});

// Its reports are not right often enough yet to refuse an inline disable. See LOCKED_KIT_RULES.
it("locks those rules in a config too, and no-plain-secret-compare only there", () => {
  expect(LOCKED_KIT_RULES.toSorted()).toEqual(
    [...DEFAULT_LOCKED_RULES, "coding-kit/no-plain-secret-compare"].toSorted(),
  );
});
