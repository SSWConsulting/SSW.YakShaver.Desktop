import { Package } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "../SettingsPageHeader";
import { ReleaseChannelSetting } from "./ReleaseChannelSetting";

interface ReleaseChannelSettingsPanelProps {
  isActive: boolean;
}

export function ReleaseChannelSettingsPanel({ isActive }: ReleaseChannelSettingsPanelProps) {
  const { t } = useTranslation("settings");
  return (
    <div className="space-y-6">
      <SettingsPageHeader
        icon={Package}
        title={t("tabs.release")}
        description={t("releases.description")}
      />

      <ReleaseChannelSetting isActive={isActive} />
    </div>
  );
}
