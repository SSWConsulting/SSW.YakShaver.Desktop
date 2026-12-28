import type { AppLanguage } from "../types/language";
import enNative from "./en/native.json";
import enSettings from "./en/settings.json";
import zhCnNative from "./zh-CN/native.json";
import zhCnSettings from "./zh-CN/settings.json";

// Must not import i18next: the ui-component-tests CI job installs only src/ui's dependencies, so
// modules here can't resolve packages. Each process builds its own i18next instance from this.

const english = {
  native: enNative,
  settings: enSettings,
};

/** English is the source of truth for which namespaces and keys exist. */
export type TranslationResources = typeof english;

export const DEFAULT_NAMESPACE = "settings";

export const resources: Record<AppLanguage, TranslationResources> = {
  en: english,
  "zh-CN": {
    native: zhCnNative,
    settings: zhCnSettings,
  },
};
