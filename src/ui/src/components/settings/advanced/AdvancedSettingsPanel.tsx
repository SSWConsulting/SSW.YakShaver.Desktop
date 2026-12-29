import { FlaskConical } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { useAdvancedSettings } from "@/contexts/AdvancedSettingsContext";
import { SettingsPageHeader } from "../SettingsPageHeader";
import { SettingsSection } from "../SettingsSection";

export function AdvancedSettingsPanel() {
  const { t } = useTranslation("settings");
  const { isYoutubeUrlWorkflowEnabled, setYoutubeUrlWorkflowEnabled } = useAdvancedSettings();
  const inputId = useId();

  return (
    <div className="flex flex-col gap-6">
      <SettingsPageHeader
        icon={FlaskConical}
        title={t("advanced.title")}
        description={t("advanced.description")}
      />

      <SettingsSection
        title={t("advanced.youtubeUrl.title")}
        description={t("advanced.youtubeUrl.description")}
        contentClassName="flex items-center justify-between gap-4"
      >
        <Switch
          id={inputId}
          checked={isYoutubeUrlWorkflowEnabled}
          onCheckedChange={setYoutubeUrlWorkflowEnabled}
        />
      </SettingsSection>
    </div>
  );
}
