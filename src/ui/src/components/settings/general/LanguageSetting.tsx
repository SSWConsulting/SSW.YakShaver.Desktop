import type { LanguagePreference } from "@shared/types/language";
import { DEFAULT_USER_SETTINGS } from "@shared/types/user-settings";
import { Languages } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";
import { SettingsSection } from "../SettingsSection";

interface LanguageSettingProps {
  isActive: boolean;
}

const LANGUAGE_PREFERENCES: readonly LanguagePreference[] = ["system", "en", "zh-CN"];

/** Each language is named in itself, so users can find theirs whatever the app is showing. */
const LANGUAGE_NAMES: Record<Exclude<LanguagePreference, "system">, string> = {
  en: "English",
  "zh-CN": "简体中文",
};

export function LanguageSetting({ isActive }: LanguageSettingProps) {
  const { t } = useTranslation("settings");
  const [currentPreference, setCurrentPreference] = useState<LanguagePreference>(
    DEFAULT_USER_SETTINGS.language,
  );
  const [isSelectable, setIsSelectable] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    if (!isActive) {
      return;
    }

    let cancelled = false;
    const loadSettings = async () => {
      try {
        const [settings, languageState] = await Promise.all([
          ipcClient.userSettings.get(),
          ipcClient.userSettings.getLanguage(),
        ]);
        if (!cancelled) {
          setCurrentPreference(settings.language);
          setIsSelectable(languageState.isSelectable);
        }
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

  const handleSelect = useCallback(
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

  if (!isSelectable) return null;

  return (
    <SettingsSection
      title={
        <>
          <Languages className="h-4 w-4" />
          {t("language.title")}
        </>
      }
      description={t("language.description")}
    >
      <div className="grid gap-2 md:grid-cols-3">
        {LANGUAGE_PREFERENCES.map((preference) => {
          const isSelected = preference === currentPreference;
          return (
            <button
              key={preference}
              type="button"
              onClick={() => void handleSelect(preference)}
              disabled={isSaving}
              aria-pressed={isSelected}
              className={cn(
                "rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors",
                "disabled:cursor-not-allowed disabled:opacity-60",
                isSelected && "border-white/50 bg-white/10",
                !isSelected && "border-white/10 hover:border-white/30 hover:bg-white/5",
              )}
            >
              {preference === "system" ? t("language.system") : LANGUAGE_NAMES[preference]}
            </button>
          );
        })}
      </div>
    </SettingsSection>
  );
}
