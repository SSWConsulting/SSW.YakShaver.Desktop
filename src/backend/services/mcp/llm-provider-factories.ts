import { createAzure } from "@ai-sdk/azure";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createOpenAI } from "@ai-sdk/openai";
import type { ProviderV3 } from "@ai-sdk/provider";
import type { ProviderName } from "../../../shared/types/llm";

type ProviderFactory = (config: { apiKey: string }) => ProviderV3;

/**
 * Creates the AI SDK client for a provider. Kept out of the shared `LLM_PROVIDER_CONFIGS` because
 * the renderer imports those for labels and defaults, and would bundle every provider SDK with them.
 */
export const LLM_PROVIDER_FACTORIES: Record<ProviderName, ProviderFactory> = {
  deepseek: createDeepSeek,
  openai: createOpenAI,
  azure: createAzure,
};
