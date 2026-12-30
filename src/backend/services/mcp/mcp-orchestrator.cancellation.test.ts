import { beforeEach, describe, expect, it, vi } from "vitest";

const requestToolApproval = vi.hoisted(() => vi.fn());

vi.mock("electron", () => ({
  BrowserWindow: { getAllWindows: vi.fn().mockReturnValue([]) },
}));
vi.mock("../telemetry/telemetry-service", () => ({
  TelemetryService: { getInstance: () => ({ trackEvent: vi.fn() }) },
}));
vi.mock("../user-interaction/user-interaction-service", () => ({
  UserInteractionService: { getInstance: () => ({ requestToolApproval }) },
}));
vi.mock("./language-model-provider", () => ({
  LanguageModelProvider: { getInstance: vi.fn() },
}));
vi.mock("./mcp-server-manager", () => ({
  MCPServerManager: { getInstanceAsync: vi.fn() },
}));
vi.mock("../../utils/error-utils", () => ({
  formatAndReportError: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
}));

import { MCPOrchestrator } from "./mcp-orchestrator";

const CREATE_ISSUE = "GitHub__issue_write";

function toolTurn(...toolCallIds: string[]) {
  return {
    response: { messages: [] },
    content: [],
    finishReason: "tool-calls",
    text: "",
    toolCalls: toolCallIds.map((toolCallId) => ({
      toolName: CREATE_ISSUE,
      toolCallId,
      input: {},
    })),
  };
}

function makeOrchestrator(
  execute: (...args: unknown[]) => unknown,
  whitelist: string[] = [CREATE_ISSUE],
) {
  const generateTextWithTools = vi.fn();
  const statics = MCPOrchestrator as unknown as Record<string, unknown>;
  statics.languageModelProvider = {
    generateTextWithTools,
    generateObject: vi.fn().mockResolvedValue({ achieved: false, artifacts: [] }),
  };
  statics.mcpServerManager = {
    collectToolsWithServerPrefixAsync: vi.fn().mockResolvedValue({ [CREATE_ISSUE]: { execute } }),
    getWhitelistWithServerPrefixAsync: vi.fn().mockResolvedValue(whitelist),
  };
  const orchestrator = Object.create(MCPOrchestrator.prototype) as MCPOrchestrator;
  return { orchestrator, generateTextWithTools };
}

const created = { content: [{ type: "text", text: "created" }] };

describe("MCPOrchestrator cancellation", () => {
  beforeEach(() => {
    requestToolApproval.mockReset();
  });

  it("runs no tool when the run was aborted while the model was answering", async () => {
    const controller = new AbortController();
    const execute = vi.fn().mockResolvedValue(created);
    const { orchestrator, generateTextWithTools } = makeOrchestrator(execute);
    generateTextWithTools.mockImplementation(async () => {
      controller.abort();
      return toolTurn("1");
    });

    await expect(
      orchestrator.manualLoopAsync("t", undefined, { signal: controller.signal }),
    ).rejects.toThrow();

    expect(execute).not.toHaveBeenCalled();
  });

  it("stops before the next tool call and the next model turn once aborted", async () => {
    const controller = new AbortController();
    const execute = vi.fn().mockImplementation(async () => {
      controller.abort();
      return created;
    });
    const { orchestrator, generateTextWithTools } = makeOrchestrator(execute);
    generateTextWithTools.mockResolvedValue(toolTurn("1", "2"));

    await expect(
      orchestrator.manualLoopAsync("t", undefined, { signal: controller.signal }),
    ).rejects.toThrow();

    expect(execute).toHaveBeenCalledTimes(1);
    expect(generateTextWithTools).toHaveBeenCalledTimes(1);
  });

  it("hands the signal to the model request and to the tool", async () => {
    const { signal } = new AbortController();
    const execute = vi.fn().mockResolvedValue(created);
    const { orchestrator, generateTextWithTools } = makeOrchestrator(execute);
    generateTextWithTools
      .mockResolvedValueOnce(toolTurn("1"))
      .mockResolvedValueOnce({ ...toolTurn(), finishReason: "stop", text: "done" });

    await orchestrator.manualLoopAsync("t", undefined, { signal });

    expect(generateTextWithTools).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      signal,
    );
    expect(execute).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ abortSignal: signal }),
    );
  });

  it("asks for approval inside waitForUser, so the wait can be left out of the timeout", async () => {
    const { orchestrator, generateTextWithTools } = makeOrchestrator(vi.fn(), []);
    generateTextWithTools.mockResolvedValue(toolTurn("1"));
    let waiting = false;
    requestToolApproval.mockImplementation(async () => {
      expect(waiting).toBe(true);
      return { kind: "deny_stop" };
    });

    const result = await orchestrator.manualLoopAsync("t", undefined, {
      waitForUser: async (ask) => {
        waiting = true;
        const answer = await ask();
        waiting = false;
        return answer;
      },
    });

    expect(requestToolApproval).toHaveBeenCalledOnce();
    expect(result.terminationReason).toBe("cancelled");
  });
});
