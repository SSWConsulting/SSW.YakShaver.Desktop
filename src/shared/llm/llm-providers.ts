import type { ProviderName } from "@shared/types/llm";

interface ProviderConfig {
  label: string;
  defaultLanguageModel?: string;
  defaultTranscriptionModel?: string;
}

export const LLM_PROVIDER_CONFIGS: Record<ProviderName, ProviderConfig> = {
  deepseek: {
    label: "DeepSeek",
    defaultLanguageModel: "deepseek-chat",
  },
  openai: {
    label: "OpenAI",
    defaultTranscriptionModel: "whisper-1",
    defaultLanguageModel: "gpt-5.2",
  },
  // TODO: This will need to be expanded when Azure is enabled as a provider.
  // https://github.com/SSWConsulting/SSW.YakShaver.Desktop/issues/530
  azure: {
    label: "Azure OpenAI",
  },
} as const;
