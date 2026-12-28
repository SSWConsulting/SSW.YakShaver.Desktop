import type { AppLanguage } from "@shared/types/language";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "./index";
import { syncLanguageWithMainAsync } from "./sync-language";

const { getLanguage, onLanguageUpdate } = vi.hoisted(() => ({
  getLanguage: vi.fn(),
  onLanguageUpdate: vi.fn(),
}));

vi.mock("@/services/ipc-client", () => ({
  ipcClient: { userSettings: { getLanguage, onLanguageUpdate } },
}));

describe("renderer i18n", () => {
  beforeEach(() => {
    getLanguage.mockReset().mockResolvedValue({ language: "zh-CN", isSelectable: true });
    onLanguageUpdate.mockReset().mockReturnValue(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("uses English before syncing", () => {
    expect(i18n.t("settings:language.title")).toBe("Language");
  });

  it("applies the main-process language", async () => {
    await syncLanguageWithMainAsync();

    expect(i18n.t("settings:language.title")).toBe("语言");
    expect(document.documentElement.lang).toBe("zh-CN");
  });

  it("follows later updates", async () => {
    let notify: (language: AppLanguage) => void = () => {};
    onLanguageUpdate.mockImplementation((callback: (language: AppLanguage) => void) => {
      notify = callback;
      return () => {};
    });
    await syncLanguageWithMainAsync();

    notify("en");

    await vi.waitFor(() => expect(i18n.t("settings:language.title")).toBe("Language"));
    expect(document.documentElement.lang).toBe("en");
  });

  it("keeps an update that arrives while the current language is being read", async () => {
    let notify: (language: AppLanguage) => void = () => {};
    onLanguageUpdate.mockImplementation((callback: (language: AppLanguage) => void) => {
      notify = callback;
      return () => {};
    });
    getLanguage.mockImplementation(async () => {
      notify("zh-CN");
      return { language: "en", isSelectable: true };
    });

    await syncLanguageWithMainAsync();

    expect(i18n.language).toBe("zh-CN");
  });

  it("stays in English when IPC fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getLanguage.mockRejectedValue(new Error("no handler"));

    await expect(syncLanguageWithMainAsync()).resolves.toBeUndefined();

    expect(i18n.language).toBe("en");
  });

  it("stays in English when the bridge is unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    onLanguageUpdate.mockImplementation(() => {
      throw new Error("electronAPI is undefined");
    });

    await expect(syncLanguageWithMainAsync()).resolves.toBeUndefined();

    expect(i18n.language).toBe("en");
  });
});
