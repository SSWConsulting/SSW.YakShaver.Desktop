import { z } from "zod";

export const AppLanguageSchema = z.enum(["en", "zh-CN"]);
export type AppLanguage = z.infer<typeof AppLanguageSchema>;

export const LanguagePreferenceSchema = z.enum(["system", ...AppLanguageSchema.options]);
export type LanguagePreference = z.infer<typeof LanguagePreferenceSchema>;

export const DEFAULT_LANGUAGE: AppLanguage = "en";

export interface LanguageState {
  /** The language the app is showing now, after resolving "system". */
  language: AppLanguage;
  /** Whether this build lets the user choose a language. */
  isSelectable: boolean;
}

const TRADITIONAL_CHINESE_REGIONS: readonly string[] = ["tw", "hk", "mo"];

function resolveSystemLanguage(systemLocale: string | undefined): AppLanguage {
  const [language, ...subtags] = (systemLocale ?? "").toLowerCase().split(/[-_]/);
  if (language !== "zh") return DEFAULT_LANGUAGE;

  // The script says which characters are used, so it outranks the region (zh-Hans-HK is Simplified).
  if (subtags.includes("hans")) return "zh-CN";
  if (subtags.includes("hant")) return DEFAULT_LANGUAGE;
  return subtags.some((subtag) => TRADITIONAL_CHINESE_REGIONS.includes(subtag))
    ? DEFAULT_LANGUAGE
    : "zh-CN";
}

/**
 * Turns the stored preference into the language to show. `preference` is `unknown` because it
 * comes from a settings file; anything unrecognised is treated as "system".
 */
export function resolveLanguage(
  preference: unknown,
  systemLocale: string | undefined,
): AppLanguage {
  const explicit = AppLanguageSchema.safeParse(preference);
  return explicit.success ? explicit.data : resolveSystemLanguage(systemLocale);
}
