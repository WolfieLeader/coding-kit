import { describe, expect, it } from "vitest";

import { isAppError } from "../errors.ts";
import { safeRedirectPath, safeUrl } from "../safe-url.ts";

const HOSTS = ["api.example.com", "files.example.com:8443"];

describe("safeUrl", () => {
  it.each([
    ["https://api.example.com/orders?id=1#top", "https://api.example.com/orders?id=1#top"],
    ["https://API.Example.com/", "https://api.example.com/"],
    ["https://api.example.com:443/", "https://api.example.com/"],
    ["https://files.example.com:8443/a", "https://files.example.com:8443/a"],
  ])("lets %s through", (input, href) => {
    expect(safeUrl(input, HOSTS).href).toBe(href);
  });

  it.each([
    ["another host", "https://evil.example/"],
    ["cloud metadata", "http://169.254.169.254/latest/meta-data/"],
    ["the same address as a number", "https://2852039166/"],
    ["a host that starts like ours", "https://api.example.com.evil.example/"],
    ["a host that ends like ours", "https://evilapi.example.com/"],
    ["a subdomain that is not listed", "https://a.api.example.com/"],
    ["our host as a user name", "https://api.example.com@evil.example/"],
    ["a user name on our host", "https://user@api.example.com/"],
    ["a password on our host", "https://:secret@api.example.com/"],
    ["another port", "https://api.example.com:8443/"],
    ["the listed host without its port", "https://files.example.com/"],
    ["a dot after the host", "https://api.example.com./"],
    ["a backslash before the host", String.raw`https:\\evil.example\@api.example.com/`],
    ["no encryption", "http://api.example.com/"],
    ["a file", "file:///etc/passwd"],
    ["a script", "javascript:alert(1)"],
    ["a path", "/orders"],
    ["no protocol", "//api.example.com/orders"],
    ["nothing", ""],
    ["no text", undefined],
  ])("refuses %s", (_name, input) => {
    expect(() => safeUrl(input, HOSTS)).toThrow("not on the list");
  });

  it("answers 400, and doesn't repeat what was sent", () => {
    const refused = (): unknown => {
      try {
        return safeUrl("https://evil.example/?token=abc", HOSTS);
      } catch (error) {
        return error;
      }
    };
    const error = refused();
    expect(isAppError(error) && error.status).toBe(400);
    expect(String(error)).not.toContain("evil.example");
  });

  it("reads the list in any case, as it reads the address", () => {
    expect(safeUrl("https://api.example.com/", ["API.Example.com"]).host).toBe("api.example.com");
    expect(() => safeUrl("https://evil.example/", ["API.Example.com"])).toThrow("not on the list");
  });

  it("allows nothing with an empty list", () => {
    expect(() => safeUrl("https://api.example.com/", [])).toThrow("not on the list");
  });
});

describe("safeRedirectPath", () => {
  it.each([
    ["/orders", "/orders"],
    ["/orders?page=2#last", "/orders?page=2#last"],
    ["/orders/../users", "/users"],
    ["/search?next=https://evil.example/", "/search?next=https://evil.example/"],
    ["/a//b", "/a//b"],
    ["/", "/"],
  ])("keeps %s", (input, path) => {
    expect(safeRedirectPath(input)).toBe(path);
  });

  it.each([
    ["another site", "https://evil.example/"],
    ["two slashes", "//evil.example"],
    ["a slash and a backslash", String.raw`/\evil.example`],
    ["two backslashes", String.raw`\\evil.example`],
    ["a tab that a browser drops", "/\t/evil.example"],
    ["a line end that a browser drops", "/\n/evil.example"],
    ["a dot that leaves two slashes", "/.//evil.example"],
    ["two dots that leave two slashes", "/a/..//evil.example"],
    ["an escaped dot that leaves two slashes", "/%2e//evil.example"],
    ["a script", "javascript:alert(1)"],
    ["a script after a space", " javascript:alert(1)"],
    ["an address that doesn't parse", "https://"],
    ["a name with no slash", "evil.example"],
    ["nothing", ""],
    ["null", null],
    ["no text", undefined],
  ])("goes home for %s", (_name, input) => {
    expect(safeRedirectPath(input, "/home")).toBe("/home");
  });

  it("stays on the site for every start that is put together from risky parts", () => {
    const parts = ["/", "\\", ".", "..", "\t", "\n", " ", "%2e", "%2f", "@", ":", "?", "#", "https:", "evil.example"];
    const starts = parts.flatMap((a) => parts.flatMap((b) => parts.flatMap((c) => [a + b + c, `/${a}${b}${c}`])));
    const site = "https://app.example.com";
    const left = starts.filter(
      (start) => new URL(safeRedirectPath(`${start}/evil.example`), `${site}/sign-in`).origin !== site,
    );
    expect(left).toStrictEqual([]);
  });
});
