import { createInstance } from "i18next";
import { DEFAULT_NAMESPACE, resources } from "../../../shared/locales";
import { DEFAULT_LANGUAGE } from "../../../shared/types/language";

/** Translations for text the main process shows itself: menus, the tray and native dialogs. */
export const mainI18n = createInstance();

// The resources are bundled, so this finishes synchronously and t() works right after import.
void mainI18n.init({
  resources,
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  defaultNS: DEFAULT_NAMESPACE,
  // Native UI shows plain text, so HTML escaping would appear literally.
  interpolation: { escapeValue: false },
});
