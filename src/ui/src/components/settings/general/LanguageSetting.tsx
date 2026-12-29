import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLanguagePreference } from "@/hooks/useLanguagePreference";
import { cn } from "@/lib/utils";
import { SettingsSection } from "../SettingsSection";

interface LanguageSettingProps {
  isActive: boolean;
}

export function LanguageSetting({ isActive }: LanguageSettingProps) {
  const { t } = useTranslation("settings");
  const { currentPreference, options, isSaving, selectPreference } =
    useLanguagePreference(isActive);

  if (!currentPreference) return null;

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
        {options.map(({ preference, label }) => {
          const isSelected = preference === currentPreference;
          return (
            <button
              key={preference}
              type="button"
              onClick={() => void selectPreference(preference)}
              disabled={isSaving}
              aria-pressed={isSelected}
              className={cn(
                "rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors",
                "disabled:cursor-not-allowed disabled:opacity-60",
                isSelected && "border-white/50 bg-white/10",
                !isSelected && "border-white/10 hover:border-white/30 hover:bg-white/5",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </SettingsSection>
  );
}
