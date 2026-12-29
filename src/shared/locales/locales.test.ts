import { describe, expect, it } from "vitest";
import { resources } from "./index";

function flatten(value: unknown, prefix = ""): Record<string, string> {
  if (typeof value === "string") return { [prefix]: value };
  if (typeof value !== "object" || value === null) {
    throw new Error(`Unsupported translation value at "${prefix}"`);
  }
  return Object.assign(
    {},
    ...Object.entries(value).map(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    ),
  );
}

/** i18next adds `_one`/`_other` per language, and Chinese only has `_other`. */
function withoutPluralSuffix(key: string): string {
  return key.replace(/_(zero|one|two|few|many|other)$/, "");
}

function baseKeys(messages: Record<string, string>): string[] {
  return [...new Set(Object.keys(messages).map(withoutPluralSuffix))].sort();
}

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(/\{\{\s*(\w+)[^}]*\}\}/g)].map((match) => match[1]))].sort();
}

const english = flatten(resources.en);
const chinese = flatten(resources["zh-CN"]);

describe("locale resources", () => {
  it("defines the same keys in English and Chinese", () => {
    expect(baseKeys(chinese)).toEqual(baseKeys(english));
  });

  it("uses the same placeholders in English and Chinese", () => {
    for (const [key, text] of Object.entries(chinese)) {
      const source = english[key] ?? english[`${withoutPluralSuffix(key)}_other`];
      expect(placeholders(text), key).toEqual(placeholders(source));
    }
  });

  it("has no empty translations", () => {
    for (const messages of [english, chinese]) {
      for (const [key, text] of Object.entries(messages)) {
        expect(text.trim(), key).not.toBe("");
      }
    }
  });
});
