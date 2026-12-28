import { describe, expect, it } from "vitest";
import { resolveLanguage } from "./language";

describe("resolveLanguage", () => {
  it.each([
    ["zh", "zh-CN"],
    ["zh-CN", "zh-CN"],
    ["zh-SG", "zh-CN"],
    ["zh-Hans-CN", "zh-CN"],
    ["zh-Hans-HK", "zh-CN"],
    ["ZH-hans", "zh-CN"],
    ["zh_CN", "zh-CN"],
    ["zh-TW", "en"],
    ["zh-HK", "en"],
    ["zh-MO", "en"],
    ["zh-Hant-CN", "en"],
    ["en-AU", "en"],
    ["fr-FR", "en"],
    ["", "en"],
    [undefined, "en"],
  ])("resolves system locale %s to %s", (locale, expected) => {
    expect(resolveLanguage("system", locale)).toBe(expected);
  });

  it("lets an explicit preference win over the system locale", () => {
    expect(resolveLanguage("en", "zh-CN")).toBe("en");
    expect(resolveLanguage("zh-CN", "en-AU")).toBe("zh-CN");
  });

  it("treats an unknown stored preference as system", () => {
    expect(resolveLanguage("de", "zh-CN")).toBe("zh-CN");
  });
});
