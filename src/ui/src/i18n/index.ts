import { DEFAULT_NAMESPACE, resources } from "@shared/locales";
import { type AppLanguage, DEFAULT_LANGUAGE } from "@shared/types/language";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";

export const i18n = createInstance();

// The resources are bundled, so this finishes synchronously and t() works right after import.
void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  defaultNS: DEFAULT_NAMESPACE,
  // React already escapes what it renders.
  interpolation: { escapeValue: false },
});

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
