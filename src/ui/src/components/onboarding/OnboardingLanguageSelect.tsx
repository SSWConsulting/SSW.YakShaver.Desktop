import { LanguagePreferenceSchema } from "@shared/types/language";
import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLanguagePreference } from "@/hooks/useLanguagePreference";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

export function OnboardingLanguageSelect() {
  const { t } = useTranslation("settings");
  const { currentPreference, options, isSaving, selectPreference } = useLanguagePreference(true);

  if (!currentPreference) return null;

  return (
    <Select
      value={currentPreference}
      onValueChange={(value) => void selectPreference(LanguagePreferenceSchema.parse(value))}
      disabled={isSaving}
    >
      <SelectTrigger size="sm" aria-label={t("language.title")}>
        <Languages aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {options.map(({ preference, label }) => (
          <SelectItem key={preference} value={preference}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
