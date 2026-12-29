import { app, BrowserWindow } from "electron";
import {
  type AppLanguage,
  DEFAULT_LANGUAGE,
  type LanguagePreference,
  resolveLanguage,
} from "../../../shared/types/language";
import { IPC_CHANNELS } from "../../ipc/channels";
import { formatErrorMessage } from "../../utils/error-utils";
import { UserSettingsStorage } from "../storage/user-settings-storage";
import { mainI18n } from "./main-i18n";

type LanguageChangeListener = () => void;

/** The single source of truth for the app language, in the main process and in every window. */
export class LanguageManager {
  private static instance: LanguageManager | undefined;
  private readonly listeners = new Set<LanguageChangeListener>();
  private preference: LanguagePreference | undefined;
  private language: AppLanguage = DEFAULT_LANGUAGE;

  private constructor() {}

  public static getInstance(): LanguageManager {
    LanguageManager.instance ??= new LanguageManager();
    return LanguageManager.instance;
  }

  public async initializeAsync(): Promise<void> {
    await this.applyPreferenceAsync(await this.readPreferenceAsync());
  }

  /** The language the app is showing now, after resolving "system". */
  public getLanguage(): AppLanguage {
    return this.language;
  }

  /** Switches the running app to `preference`. Saving it is the caller's job. */
  public async applyPreferenceAsync(preference: LanguagePreference): Promise<void> {
    const language = resolveLanguage(preference, this.getSystemLocale());
    const hasLanguageChanged = language !== this.language;
    const hasPreferenceChanged = preference !== this.preference;
    this.preference = preference;
    this.language = language;

    if (hasLanguageChanged) {
      await mainI18n.changeLanguage(language);
      for (const listener of this.listeners) listener();
    }
    // The language setting shows the preference, so windows hear about a new one even when it
    // resolves to the same language.
    if (hasLanguageChanged || hasPreferenceChanged) this.broadcast();
  }

  /** Runs `listener` after the main process has switched language. Returns an unsubscribe function. */
  public onChange(listener: LanguageChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async readPreferenceAsync(): Promise<LanguagePreference> {
    try {
      return (await UserSettingsStorage.getInstance().getSettingsAsync()).language;
    } catch (error) {
      console.error("Failed to read the language setting:", formatErrorMessage(error));
      return "system";
    }
  }

  private getSystemLocale(): string {
    return app.getPreferredSystemLanguages()[0] ?? app.getLocale();
  }

  private broadcast(): void {
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed() || window.webContents.isDestroyed()) continue;
      window.webContents.send(IPC_CHANNELS.SETTINGS_LANGUAGE_UPDATE, this.language);
    }
  }
}
