import { AppError, toErrorInfo } from "@shared/utils/app-error";
import { afterEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n";
import { formatErrorMessage, formatIpcErrorMessage } from "@/utils";
import { describeError, resultError, translateError, translateMessage } from "./backend-message";

const duplicate = new AppError("mcp.duplicateName", { name: "GitHub" });

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("backend messages in English", () => {
  it("shows exactly what the backend said", () => {
    expect(formatErrorMessage(duplicate)).toBe(duplicate.message);
    expect(translateError(toErrorInfo(duplicate))).toBe(duplicate.message);
    expect(describeError(new Error("boom"))).toBe("boom");
    expect(describeError({ error: "boom" })).toBe("boom");
  });
});

describe("backend messages in Chinese", () => {
  it("translates an error by its code", async () => {
    await i18n.changeLanguage("zh-CN");

    const text = "已存在名为“GitHub”的服务器";
    expect(formatErrorMessage(duplicate)).toBe(text);
    expect(formatIpcErrorMessage(duplicate)).toBe(text);
    expect(translateError(toErrorInfo(duplicate))).toBe(text);
    expect(describeError(toErrorInfo(duplicate))).toBe(text);
  });

  it("adds a Chinese summary to an error without a code", async () => {
    await i18n.changeLanguage("zh-CN");

    expect(describeError(new Error("boom"))).toBe("操作失败：boom");
    expect(describeError({ error: "boom" })).toBe("操作失败：boom");
    // Inside a translated sentence the summary is already there.
    expect(formatErrorMessage(new Error("boom"))).toBe("boom");
  });

  it("falls back to the original text for a code it does not know", async () => {
    await i18n.changeLanguage("zh-CN");
    expect(translateError({ error: "boom", errorCode: "no.such.code" })).toBe("boom");
  });

  it("translates a status message by its code", async () => {
    await i18n.changeLanguage("zh-CN");
    expect(
      translateMessage("Healthy - 3 tools available", {
        messageCode: "health.tools",
        messageParams: { count: 3 },
      }),
    ).toBe("正常 - 3 个可用工具");
    expect(translateMessage("Healthy - x", {})).toBe("Healthy - x");
    expect(translateMessage(undefined, {})).toBeUndefined();
  });
});

describe("resultError", () => {
  it("keeps the code of a failed result", () => {
    expect(resultError(toErrorInfo(duplicate), "fallback")).toMatchObject({
      code: "mcp.duplicateName",
    });
  });

  it("does not add a summary to a fallback that is already translated", async () => {
    await i18n.changeLanguage("zh-CN");
    expect(describeError(resultError({}, "重试失败"))).toBe("重试失败");
    expect(describeError(resultError(undefined, "重试失败"))).toBe("重试失败");
    expect(describeError(resultError({ error: "boom" }, "重试失败"))).toBe("操作失败：boom");
  });
});
