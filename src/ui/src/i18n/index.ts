import { DEFAULT_NAMESPACE, resources } from "@shared/locales";
import { DEFAULT_LANGUAGE } from "@shared/types/language";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import { z } from "zod";

export const i18n = createInstance();

// zod writes its own message wherever a schema doesn't set one.
i18n.on("languageChanged", (language) => {
  z.config(language === "zh-CN" ? z.locales.zhCN() : z.locales.en());
});

// The resources are bundled, so this finishes synchronously and t() works right after import.
void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  defaultNS: DEFAULT_NAMESPACE,
  // React already escapes what it renders.
  interpolation: { escapeValue: false },
});

/** Locale for dates and numbers. English keeps the system's regional format, as it always has. */
export function getFormatLocale(): string | undefined {
  return i18n.language === DEFAULT_LANGUAGE ? undefined : i18n.language;
}
