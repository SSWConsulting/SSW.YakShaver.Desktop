import { Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "../SettingsPageHeader";
import { CloseBehaviorSetting } from "./CloseBehaviorSetting";
import { ExecutingTaskTimeoutSetting } from "./ExecutingTaskTimeoutSetting";
import { KeyMappingSetting } from "./KeyMappingSetting";
import { LanguageSetting } from "./LanguageSetting";
import { StartupSetting } from "./StartupSetting";
import { ToolApprovalSetting } from "./ToolApprovalSetting";

interface GeneralSettingsPanelProps {
  isActive: boolean;
}

export function GeneralSettingsPanel({ isActive }: GeneralSettingsPanelProps) {
  const { t } = useTranslation("settings");
  return (
    <div className="space-y-6">
      <SettingsPageHeader
        icon={Settings2}
        title={t("tabs.general")}
        description={t("general.description")}
      />

      <ToolApprovalSetting isActive={isActive} />
      <ExecutingTaskTimeoutSetting isActive={isActive} />
      <LanguageSetting isActive={isActive} />
      <KeyMappingSetting isActive={isActive} />
      <StartupSetting isActive={isActive} />
      <CloseBehaviorSetting isActive={isActive} />
    </div>
  );
}
