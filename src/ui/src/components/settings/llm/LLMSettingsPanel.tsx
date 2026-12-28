import { Brain } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "../SettingsPageHeader";
import { LanguageModelSetting } from "./LanguageModelSetting";
import { OrchestratorBackendSetting } from "./OrchestratorBackendSetting";
import { TranscriptionModelSetting } from "./TranscriptionModelSetting";

interface LLMSettingsPanelProps {
  isActive: boolean;
}

export function LLMSettingsPanel({ isActive }: LLMSettingsPanelProps) {
  const { t } = useTranslation("settings");
  return (
    <div className="space-y-6">
      <SettingsPageHeader icon={Brain} title={t("tabs.llm")} description={t("llm.description")} />

      <LanguageModelSetting isActive={isActive} />
      <TranscriptionModelSetting isActive={isActive} />
      <OrchestratorBackendSetting isActive={isActive} />
    </div>
  );
}
