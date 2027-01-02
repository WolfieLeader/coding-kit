import { describe, expect, it } from "vitest";

import { findEndDate, takeIssue } from "../src/plugin/expiry.ts";

const LENGTH = 150_000;

/** How long a read of this part takes when it fills a long text. A quadratic one takes seconds. */
function timeOf(read: (text: string) => unknown, part: string): number {
  const text = part.repeat(LENGTH / part.length);
  const start = performance.now();
  read(text);
  return performance.now() - start;
}

describe("a long text", () => {
  it.each(["https://a/", "https://a/ ", "(https://a/", "a/", "a-", "#0", "(", "a/b#", " "])(
    "of %j is read for its issue in no time",
    (part) => {
      expect(timeOf(takeIssue, part)).toBeLessThan(500);
      expect(timeOf((text) => takeIssue(`expires: 2027-01-20 ${text}`), part)).toBeLessThan(500);
    },
  );

  it.each([
    "expires ",
    "expires:",
    "; expires: 3 ",
    "expires 2027-01-20 ",
    "expires 2027-01-20 a/",
    "expires=",
    " ",
    "; ",
  ])("of %j is read for its end date in no time", (part) => {
    expect(timeOf(findEndDate, part)).toBeLessThan(500);
    expect(timeOf((text) => findEndDate(`expires${text}`), part)).toBeLessThan(500);
  });
});
