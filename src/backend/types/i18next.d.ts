import type { DEFAULT_NAMESPACE, TranslationResources } from "../../shared/locales";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: typeof DEFAULT_NAMESPACE;
    resources: TranslationResources;
  }
}
