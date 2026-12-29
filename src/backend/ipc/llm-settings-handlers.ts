import type { LLMConfigV2 } from "@shared/types/llm";
import { type IpcMainInvokeEvent, ipcMain } from "electron";
import { checkClaudeReadiness } from "../services/mcp/claude-readiness";
import { LanguageModelProvider } from "../services/mcp/language-model-provider";
import { LlmStorage } from "../services/storage/llm-storage";
import { IPC_CHANNELS } from "./channels";
import { withErrorCode } from "./coded-handler";

export class LLMSettingsIPCHandlers {
  private secureStorage = LlmStorage.getInstance();

  constructor() {
    this.registerHandlers();
  }

  private registerHandlers(): void {
    ipcMain.handle(
      IPC_CHANNELS.LLM_SET_CONFIG,
      async (_event: IpcMainInvokeEvent, config: LLMConfigV2) => {
        if (!config) throw new Error("Invalid LLM config");
        await this.secureStorage.storeLLMConfig(config);
        return { success: true };
      },
    );

    ipcMain.handle(IPC_CHANNELS.LLM_GET_CONFIG, async () => {
      const cfg = await this.secureStorage.getLLMConfig();
      return cfg;
    });

    ipcMain.handle(IPC_CHANNELS.LLM_CLEAR_CONFIG, async () => {
      await this.secureStorage.clearLLMConfig();
      return { success: true };
    });

    ipcMain.handle(
      IPC_CHANNELS.LLM_CHECK_HEALTH,
      withErrorCode(async () => {
        const provider = await LanguageModelProvider.getInstance();
        return await provider.checkHealth();
      }),
    );

    // Readiness of the Claude Code (local-claude) orchestration backend — installed + (best-effort)
    // authenticated — so the UI can warn BEFORE a run that Claude Code can't be driven.
    ipcMain.handle(IPC_CHANNELS.LLM_CHECK_ORCHESTRATOR_READINESS, async () => {
      return await checkClaudeReadiness();
    });
  }
}
