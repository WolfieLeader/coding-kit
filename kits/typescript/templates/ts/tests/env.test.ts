import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import { EnvError, optionalString, requireInt, requireString, requireUrl } from "../env.ts";

describe("env", () => {
  it("requireString trims valid values and rejects missing or blank input", () => {
    expect(requireString("APP_NAME", { APP_NAME: "  billing-api  " })).toBe("billing-api");
    expect(() => requireString("APP_NAME", {})).toThrow(EnvError);
    expect(() => requireString("APP_NAME", { APP_NAME: "   \t\n" })).toThrow(EnvError);
  });

  it("optionalString returns fallback when missing or whitespace-only", () => {
    expect(optionalString("LOG_LEVEL", "info", {})).toBe("info");
    expect(optionalString("LOG_LEVEL", "info", { LOG_LEVEL: "   " })).toBe("info");
    expect(optionalString("LOG_LEVEL", "info", { LOG_LEVEL: " warn " })).toBe("warn");
  });

  it("requireInt validates strict base-10 integers and inclusive bounds", () => {
    expect(requireInt("PORT", { min: 1, max: 65535 }, { PORT: "8080" })).toBe(8080);
    expect(requireInt("OFFSET", {}, { OFFSET: "-42" })).toBe(-42);

    expect(() => requireInt("PORT", {}, { PORT: "3.14" })).toThrow(EnvError);
    expect(() => requireInt("PORT", {}, { PORT: "8080abc" })).toThrow(EnvError);
    expect(() => requireInt("PORT", {}, { PORT: "999999999999999999999" })).toThrow(EnvError);
    expect(() => requireInt("PORT", { min: 1024 }, { PORT: "80" })).toThrow(EnvError);
    expect(() => requireInt("PORT", { max: 100 }, { PORT: "101" })).toThrow(EnvError);
  });

  it("names the variable and never its value, which may hold a password", () => {
    const source = { DATABASE_URL: "postgres://app:Xy/7example@db.internal:5432/app", PORT: "7example" };
    const failures = [() => requireUrl("DATABASE_URL", {}, source), () => requireInt("PORT", {}, source)];
    for (const read of failures) {
      let said = "";
      try {
        read();
      } catch (error) {
        said = inspect(error);
      }
      expect(said).toMatch(/Invalid environment variable (?:DATABASE_URL|PORT)/);
      expect(said).not.toContain("7example");
    }
  });

  it("requireUrl parses valid URLs and blocks disallowed protocols", () => {
    const parsed = requireUrl("API_URL", {}, { API_URL: "https://api.example.com/v1" });
    expect(parsed.origin).toBe("https://api.example.com");

    expect(() => requireUrl("API_URL", {}, { API_URL: "not-a-url" })).toThrow(EnvError);
    expect(() => requireUrl("API_URL", {}, { API_URL: "javascript:alert(1)" })).toThrow(EnvError);
    expect(() => requireUrl("API_URL", {}, { API_URL: "file:///etc/passwd" })).toThrow(EnvError);

    const dbUrl = requireUrl(
      "DATABASE_URL",
      { protocols: ["postgres:", "postgresql:"] },
      { DATABASE_URL: "postgres://localhost:5432/app" },
    );
    expect(dbUrl.protocol).toBe("postgres:");
  });
});
