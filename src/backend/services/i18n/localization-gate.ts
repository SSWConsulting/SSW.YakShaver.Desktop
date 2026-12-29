const PR_BUILD_VERSION_MARKER = "-beta.";

/**
 * Stable builds stay in English until every screen is translated, so nobody sees a half-translated
 * app. TODO: Remove once the localisation work is complete.
 */
export function isLocalizationEnabled(isPackaged: boolean, version: string): boolean {
  return !isPackaged || version.includes(PR_BUILD_VERSION_MARKER);
}
