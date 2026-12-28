import type { AppLanguage } from "@shared/types/language";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { i18n } from "./index";

async function applyLanguageAsync(language: AppLanguage): Promise<void> {
  await i18n.changeLanguage(language);
  document.documentElement.lang = language;
}

/**
 * Matches this window to the main process's language and keeps following it. Never rejects:
 * if the main process can't be reached, the window still renders in English.
 */
export async function syncLanguageWithMainAsync(): Promise<void> {
  try {
    // Subscribe before reading, so a change made during the read isn't missed or overwritten.
    let hasNewerUpdate = false;
    ipcClient.userSettings.onLanguageUpdate((language) => {
      hasNewerUpdate = true;
      void applyLanguageAsync(language);
    });

    const { language } = await ipcClient.userSettings.getLanguage();
    if (!hasNewerUpdate) await applyLanguageAsync(language);
  } catch (error) {
    console.error("Failed to sync the app language:", formatErrorMessage(error));
  }
}
