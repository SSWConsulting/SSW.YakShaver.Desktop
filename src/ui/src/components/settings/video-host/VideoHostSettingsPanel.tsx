import { Youtube } from "lucide-react";
import { useTranslation } from "react-i18next";
import { YouTubeConnection } from "../../auth/YouTubeConnection";
import { SettingsPageHeader } from "../SettingsPageHeader";

interface VideoHostSettingsPanelProps {
  isActive: boolean;
}

export function VideoHostSettingsPanel({ isActive }: VideoHostSettingsPanelProps) {
  const { t } = useTranslation("settings");
  if (!isActive) {
    return null;
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        icon={Youtube}
        title={t("tabs.videoHost")}
        description={t("videoHost.description")}
      />

      <div className="grid gap-4">
        <YouTubeConnection buttonSize="lg" />
      </div>
    </div>
  );
}
