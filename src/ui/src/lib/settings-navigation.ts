export const OPEN_SETTINGS_TAB_EVENT = "open-settings-tab";

/** Opens the Settings dialog on the given tab. */
export function openSettingsTab(tabId: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_TAB_EVENT, { detail: { tabId } }));
}
