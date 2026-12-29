import { app, BrowserWindow } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "../../ipc/channels";
import { UserSettingsStorage } from "../storage/user-settings-storage";
import { LanguageManager } from "./language-manager";
import { mainI18n } from "./main-i18n";

const mockApp = vi.hoisted(() => ({
  isPackaged: false,
  getVersion: vi.fn(),
  getLocale: vi.fn(),
  getPreferredSystemLanguages: vi.fn(),
}));

vi.mock("electron", () => ({
  app: mockApp,
  BrowserWindow: { getAllWindows: vi.fn() },
}));
vi.mock("../storage/user-settings-storage");

const getSettingsAsync = vi.fn();
const updateSettingsAsync = vi.fn();

function createWindow(options: { destroyed: boolean }) {
  return {
    isDestroyed: () => options.destroyed,
    webContents: { isDestroyed: () => options.destroyed, send: vi.fn() },
  };
}

function setWindows(...windows: ReturnType<typeof createWindow>[]) {
  // Only the members LanguageManager touches are stubbed.
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue(windows as unknown as BrowserWindow[]);
}

describe("LanguageManager", () => {
  let manager: LanguageManager;

  beforeEach(() => {
    vi.clearAllMocks();
    mockApp.isPackaged = false;
    mockApp.getVersion.mockReturnValue("0.6.0");
    mockApp.getLocale.mockReturnValue("en-US");
    vi.mocked(app.getPreferredSystemLanguages).mockReturnValue(["en-AU"]);
    getSettingsAsync.mockReset().mockResolvedValue({ language: "system" });
    vi.mocked(UserSettingsStorage.getInstance).mockReturnValue({
      getSettingsAsync,
      updateSettingsAsync,
    } as unknown as UserSettingsStorage);
    setWindows();
    // @ts-expect-error - resetting the private singleton for test isolation
    LanguageManager.instance = undefined;
    manager = LanguageManager.getInstance();
  });

  afterEach(async () => {
    await mainI18n.changeLanguage("en");
  });

  it("resolves the system language on initialize", async () => {
    mockApp.getPreferredSystemLanguages.mockReturnValue(["zh-Hans-CN", "en-US"]);

    await manager.initializeAsync();

    expect(manager.getState()).toEqual({ language: "zh-CN", isSelectable: true });
    expect(mainI18n.language).toBe("zh-CN");
  });

  it("uses the app locale when the system reports no preferred languages", async () => {
    mockApp.getPreferredSystemLanguages.mockReturnValue([]);
    mockApp.getLocale.mockReturnValue("zh-CN");

    await manager.initializeAsync();

    expect(manager.getState().language).toBe("zh-CN");
  });

  it("stays English in a stable build even when zh-CN is stored", async () => {
    mockApp.isPackaged = true;
    getSettingsAsync.mockResolvedValue({ language: "zh-CN" });

    await manager.initializeAsync();

    expect(manager.getState()).toEqual({ language: "en", isSelectable: false });
    expect(updateSettingsAsync).not.toHaveBeenCalled();
  });

  it("falls back to the system language when settings cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getSettingsAsync.mockRejectedValue(new Error("corrupted"));
    mockApp.getPreferredSystemLanguages.mockReturnValue(["zh-CN"]);

    await manager.initializeAsync();

    expect(manager.getState().language).toBe("zh-CN");
  });

  it("notifies listeners and windows after switching", async () => {
    const window = createWindow({ destroyed: false });
    setWindows(window);
    const languagesSeen: string[] = [];
    manager.onChange(() => languagesSeen.push(mainI18n.language));

    await manager.applyPreferenceAsync("zh-CN");

    expect(languagesSeen).toEqual(["zh-CN"]);
    expect(window.webContents.send).toHaveBeenCalledWith(
      IPC_CHANNELS.SETTINGS_LANGUAGE_UPDATE,
      "zh-CN",
    );
  });

  it("skips destroyed windows", async () => {
    const destroyed = createWindow({ destroyed: true });
    const open = createWindow({ destroyed: false });
    setWindows(destroyed, open);

    await manager.applyPreferenceAsync("zh-CN");

    expect(destroyed.webContents.send).not.toHaveBeenCalled();
    expect(open.webContents.send).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the preference is unchanged", async () => {
    await manager.initializeAsync();
    const window = createWindow({ destroyed: false });
    setWindows(window);
    const listener = vi.fn();
    manager.onChange(listener);

    await manager.applyPreferenceAsync("system");

    expect(listener).not.toHaveBeenCalled();
    expect(window.webContents.send).not.toHaveBeenCalled();
  });

  it("tells windows about a new preference that resolves to the same language", async () => {
    await manager.initializeAsync();
    const window = createWindow({ destroyed: false });
    setWindows(window);
    const listener = vi.fn();
    manager.onChange(listener);

    await manager.applyPreferenceAsync("en");

    expect(listener).not.toHaveBeenCalled();
    expect(window.webContents.send).toHaveBeenCalledWith(
      IPC_CHANNELS.SETTINGS_LANGUAGE_UPDATE,
      "en",
    );
  });

  it("stops notifying after unsubscribe", async () => {
    const listener = vi.fn();
    const unsubscribe = manager.onChange(listener);
    unsubscribe();

    await manager.applyPreferenceAsync("zh-CN");

    expect(listener).not.toHaveBeenCalled();
  });
});
