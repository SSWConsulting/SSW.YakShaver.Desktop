import { useTranslation } from "react-i18next";
import { BaseModelKeyManager } from "./BaseModelKeyManager";

interface TranscriptionModelSettingProps {
  isActive: boolean;
}

export function TranscriptionModelSetting({ isActive }: TranscriptionModelSettingProps) {
  const { t } = useTranslation("settings");
  return (
    <BaseModelKeyManager
      isActive={isActive}
      modelType="transcriptionModel"
      title={t("llm.transcriptionModel.title")}
      description={t("llm.transcriptionModel.description")}
    />
  );
}
