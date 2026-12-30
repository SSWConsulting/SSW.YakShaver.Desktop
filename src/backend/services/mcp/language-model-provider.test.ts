import { beforeEach, describe, expect, it, vi } from "vitest";

const generateText = vi.hoisted(() => vi.fn());

vi.mock("ai", () => ({ generateText, Output: {} }));
vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: () => [] } }));
vi.mock("../../utils/error-utils", () => ({ formatAndReportError: String }));
vi.mock("../storage/llm-storage", () => ({
  LlmStorage: {
    getInstance: () => ({
      getLLMConfig: async () => ({ languageModel: { provider: "openai", apiKey: "test" } }),
    }),
  },
}));
vi.mock("./llm-provider-factories", () => ({
  LLM_PROVIDER_FACTORIES: { openai: () => ({ languageModel: () => ({}) }) },
}));

import type { ToolSet } from "ai";
import { LanguageModelProvider } from "./language-model-provider";

describe("LanguageModelProvider.generateTextWithTools", () => {
  beforeEach(() => generateText.mockReset().mockResolvedValue({}));

  it("turns strict mode off, so that the model can leave optional arguments out", async () => {
    const provider = await LanguageModelProvider.getInstance();
    const tools = {
      GitHub__issue_write: { description: "Create an issue", inputSchema: {}, execute: vi.fn() },
    } as unknown as ToolSet;

    await provider.generateTextWithTools([], tools);

    expect(generateText.mock.calls[0][0].tools).toEqual({
      GitHub__issue_write: { description: "Create an issue", inputSchema: {}, strict: false },
    });
  });
});
