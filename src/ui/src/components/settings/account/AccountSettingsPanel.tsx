import { CircleUserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "../SettingsPageHeader";
import { ResetAccountSetting } from "./ResetAccountSetting";
import { SetupWizardSetting } from "./SetupWizardSetting";
import { TelemetryUsageDataSetting } from "./TelemetryUsageDataSetting";

interface AccountSettingsPanelProps {
  isActive: boolean;
}

export function AccountSettingsPanel({ isActive }: AccountSettingsPanelProps) {
  const { t } = useTranslation("settings");
  if (!isActive) {
    return null;
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        icon={CircleUserRound}
        title={t("tabs.account")}
        description={t("account.description")}
      />

      <TelemetryUsageDataSetting />
      <SetupWizardSetting />
      <ResetAccountSetting />
    </div>
  );
}
