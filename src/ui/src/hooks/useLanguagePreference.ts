import { type LanguagePreference, LanguagePreferenceSchema } from "@shared/types/language";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";

/** Each language is named in itself, so users can find theirs whatever the app is showing. */
const LANGUAGE_NAMES: Record<Exclude<LanguagePreference, "system">, string> = {
  en: "English",
  "zh-CN": "简体中文",
};

/**
 * The saved language preference (null until loaded) and the choices for it. Loads and follows it
 * while active.
 */
export function useLanguagePreference(isActive: boolean) {
  const { t } = useTranslation("settings");
  const [currentPreference, setCurrentPreference] = useState<LanguagePreference | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    if (!isActive) {
      return;
    }

    let cancelled = false;
    const loadSettings = async () => {
      try {
        const settings = await ipcClient.userSettings.get();
        if (!cancelled) setCurrentPreference(settings.language);
      } catch (error) {
        console.error("Failed to load language setting", error);
        toast.error(i18n.t("settings:language.loadFailed", { error: formatErrorMessage(error) }));
      }
    };

    void loadSettings();
    // The preference can also change outside this panel, for example from the CLI.
    const unsubscribe = ipcClient.userSettings.onLanguageUpdate(() => void loadSettings());
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isActive]);

  const selectPreference = useCallback(
    async (preference: LanguagePreference) => {
      if (preference === currentPreference) {
        return;
      }

      setIsSaving(true);
      try {
        const result = await ipcClient.userSettings.update({ language: preference });
        if (!result.success) {
          throw resultError(result, "");
        }

        setCurrentPreference(preference);
        // Read from the instance, not the hook's `t`, which still holds the previous language here.
        toast.success(i18n.t("settings:language.updated"));
      } catch (error) {
        console.error("Failed to update language", error);
        toast.error(i18n.t("settings:language.updateFailed", { error: formatErrorMessage(error) }));
      } finally {
        setIsSaving(false);
      }
    },
    [currentPreference],
  );

  const options = LanguagePreferenceSchema.options.map((preference) => ({
    preference,
    label: preference === "system" ? t("language.system") : LANGUAGE_NAMES[preference],
  }));

  return { currentPreference, options, isSaving, selectPreference };
}
