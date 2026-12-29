import type { AppLanguage } from "../types/language";
import enBackend from "./en/backend.json";
import enCommon from "./en/common.json";
import enNative from "./en/native.json";
import enSettings from "./en/settings.json";
import enWorkflow from "./en/workflow.json";
import zhCnBackend from "./zh-CN/backend.json";
import zhCnCommon from "./zh-CN/common.json";
import zhCnNative from "./zh-CN/native.json";
import zhCnSettings from "./zh-CN/settings.json";
import zhCnWorkflow from "./zh-CN/workflow.json";

// Must not import i18next: the ui-component-tests CI job installs only src/ui's dependencies, so
// modules here can't resolve packages. Each process builds its own i18next instance from this.

const english = {
  backend: enBackend,
  common: enCommon,
  native: enNative,
  settings: enSettings,
  workflow: enWorkflow,
};

/** English is the source of truth for which namespaces and keys exist. */
export type TranslationResources = typeof english;

export const DEFAULT_NAMESPACE = "settings";

/**
 * Other languages have different plural forms, so only their namespaces are typed here;
 * locales.test.ts checks their keys.
 */
type TranslatedResources = Record<keyof TranslationResources, object>;

export const resources: Record<AppLanguage, TranslatedResources> = {
  en: english,
  "zh-CN": {
    backend: zhCnBackend,
    common: zhCnCommon,
    native: zhCnNative,
    settings: zhCnSettings,
    workflow: zhCnWorkflow,
  },
};
