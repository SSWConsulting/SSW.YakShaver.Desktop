import { BrowserWindow, type IpcMainInvokeEvent, ipcMain } from "electron";
import type { ErrorInfo } from "../../shared/types/backend-message";
import {
  type Hotkeys,
  type PartialUserSettings,
  PartialUserSettingsSchema,
} from "../../shared/types/user-settings";
import { AppError, toErrorInfo } from "../../shared/utils/app-error";
import { LanguageManager } from "../services/i18n/language-manager";
import { HotkeyManager } from "../services/settings/hotkey-manager";
import { applyOpenAtLoginSetting } from "../services/settings/login-item";
import { UserSettingsStorage } from "../services/storage/user-settings-storage";
import type { TrayManager } from "../services/tray/tray-manager";
import { IPC_CHANNELS } from "./channels";

export class UserSettingsIPCHandlers {
  private readonly storage: UserSettingsStorage;
  private readonly hotkeyManager: HotkeyManager;
  private trayManager: TrayManager;

  constructor(trayManager: TrayManager) {
    this.storage = UserSettingsStorage.getInstance();
    this.hotkeyManager = HotkeyManager.getInstance();
    this.trayManager = trayManager;
    this.registerHandlers();
  }

  public async initialize(): Promise<void> {
    await this.syncLoginItemSettings();
    await this.initializeHotkeys();
  }

  private async syncLoginItemSettings(): Promise<void> {
    try {
      const settings = await this.storage.getSettingsAsync();
      applyOpenAtLoginSetting(settings.openAtLogin);
    } catch (error) {
      console.error("Failed to sync login item settings on startup", error);
    }
  }

  private async initializeHotkeys(): Promise<void> {
    try {
      const settings = await this.storage.getSettingsAsync();
      if (!settings.hotkeys) return;

      const result = this.hotkeyManager.registerHotkeys(settings.hotkeys);
      if (!result.success && result.failedActions) {
        console.error("Failed to register some hotkeys on startup:", result.failedActions);
      }

      this.broadcastHotkeyConfig(settings.hotkeys);
    } catch (error) {
      console.error("Failed to initialize hotkeys on startup", error);
    }
  }

  private broadcastHotkeyConfig(hotkeys: Hotkeys): void {
    if (this.trayManager) {
      const recordHotkey = hotkeys.startRecording ?? "";
      this.trayManager.setRecordHotkey(recordHotkey);
    }

    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IPC_CHANNELS.SETTINGS_HOTKEY_UPDATE, hotkeys);
    }
  }

  private async handleHotkeysUpdate(
    hotkeys: PartialUserSettings["hotkeys"],
  ): Promise<{ success: boolean } & Partial<ErrorInfo>> {
    if (!hotkeys) {
      return { success: true };
    }

    const currentSettings = await this.storage.getSettingsAsync();
    const newHotkeys = { ...currentSettings.hotkeys, ...hotkeys };

    const result = this.hotkeyManager.registerHotkeys(newHotkeys);

    if (!result.success && result.failedActions) {
      this.hotkeyManager.registerHotkeys(currentSettings.hotkeys);

      const failedHotkey = result.failedActions[0];
      if (failedHotkey.inUse) {
        const error = new AppError("shortcut.inUse", { shortcut: failedHotkey.keybind });
        return { success: false, ...toErrorInfo(error) };
      }
      return {
        success: false,
        error: `Failed to register "${failedHotkey.keybind}": ${failedHotkey.reason}`,
      };
    }

    await this.storage.updateSettingsAsync({ hotkeys: newHotkeys });

    this.broadcastHotkeyConfig(newHotkeys);

    return { success: true };
  }

  /** Applies settings that change something beyond the stored file. Call only after saving. */
  private async applySideEffectsAsync(patch: PartialUserSettings): Promise<void> {
    if (patch.openAtLogin !== undefined) {
      applyOpenAtLoginSetting(patch.openAtLogin);
    }
    if (patch.language !== undefined) {
      await LanguageManager.getInstance().applyPreferenceAsync(patch.language);
    }
  }

  private registerHandlers(): void {
    ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async () => {
      return await this.storage.getSettingsAsync();
    });

    ipcMain.handle(IPC_CHANNELS.SETTINGS_GET_LANGUAGE, () =>
      LanguageManager.getInstance().getState(),
    );

    ipcMain.handle(
      IPC_CHANNELS.SETTINGS_UPDATE,
      async (_event: IpcMainInvokeEvent, patch: unknown) => {
        // Validate the patch
        const validation = PartialUserSettingsSchema.safeParse(patch);
        if (!validation.success) {
          console.error("Invalid settings patch:", validation.error);
          return { success: false, error: "Invalid settings data" };
        }

        const validPatch = validation.data;

        // Handle hotkeys separately (needs validation before saving)
        if (validPatch.hotkeys !== undefined) {
          const hotkeyResult = await this.handleHotkeysUpdate(validPatch.hotkeys);
          if (!hotkeyResult.success) {
            return hotkeyResult;
          }

          // Remove hotkeys from patch to avoid double-processing
          const { hotkeys, ...restOfPatch } = validPatch;

          // Save remaining settings
          if (Object.keys(restOfPatch).length > 0) {
            await this.storage.updateSettingsAsync(restOfPatch);
            await this.applySideEffectsAsync(restOfPatch);
          }
        } else {
          // No hotkeys, just save and apply side effects
          await this.storage.updateSettingsAsync(validPatch);
          await this.applySideEffectsAsync(validPatch);
        }

        return { success: true };
      },
    );
  }
}
