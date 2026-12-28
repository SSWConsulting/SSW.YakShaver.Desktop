import type { PartialUserSettings } from "../../../shared/types/user-settings";
import { LanguageManager } from "../i18n/language-manager";
import { applyOpenAtLoginSetting } from "./login-item";

/**
 * Applies settings that change something beyond the stored file. Every write path (the Settings IPC
 * handler and the CLI bridge) must call this after saving, or a change only takes effect on restart.
 */
export async function applySettingsSideEffectsAsync(patch: PartialUserSettings): Promise<void> {
  if (patch.openAtLogin !== undefined) {
    applyOpenAtLoginSetting(patch.openAtLogin);
  }
  if (patch.language !== undefined) {
    await LanguageManager.getInstance().applyPreferenceAsync(patch.language);
  }
}
