import { useTranslation } from "react-i18next";
import { BaseModelKeyManager } from "./BaseModelKeyManager";

interface LanguageModelSettingProps {
  isActive: boolean;
}

export function LanguageModelSetting({ isActive }: LanguageModelSettingProps) {
  const { t } = useTranslation("settings");
  return (
    <BaseModelKeyManager
      isActive={isActive}
      modelType="languageModel"
      title={t("llm.languageModel.title")}
      description={t("llm.languageModel.description")}
    />
  );
}
