import { afterEach, describe, expect, it } from "vitest";
import { mainI18n } from "./main-i18n";

describe("mainI18n", () => {
  afterEach(async () => {
    await mainI18n.changeLanguage("en");
  });

  it("translates to English as soon as it is imported", () => {
    expect(mainI18n.t("native:tray.open")).toBe("Open YakShaver");
  });

  it("translates to Chinese after switching language", async () => {
    await mainI18n.changeLanguage("zh-CN");
    expect(mainI18n.t("native:tray.open")).toBe("打开 YakShaver");
  });

  it("does not HTML-escape interpolated values", () => {
    expect(mainI18n.t("native:tray.recordWithHotkey", { hotkey: "Ctrl+'" })).toBe(
      "Record Shave (Ctrl+')",
    );
  });
});
