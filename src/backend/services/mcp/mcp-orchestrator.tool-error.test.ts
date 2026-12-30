import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  BrowserWindow: { getAllWindows: vi.fn().mockReturnValue([]) },
}));
vi.mock("../telemetry/telemetry-service", () => ({
  TelemetryService: { getInstance: () => ({ trackEvent: vi.fn() }) },
}));
vi.mock("../user-interaction/user-interaction-service", () => ({
  UserInteractionService: { getInstance: vi.fn() },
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

function toolTurn(toolName: string) {
  return {
    response: { messages: [] },
    content: [],
    finishReason: "tool-calls",
    text: "",
    toolCalls: [{ toolName, toolCallId: "call-1", input: {} }],
  };
}

const finalTurn = {
  response: { messages: [] },
  content: [],
  finishReason: "stop",
  text: "done",
  toolCalls: [],
};

function makeOrchestrator(execute: (...args: unknown[]) => unknown) {
  // The loop reuses one messages array, so keep a copy of what each turn received.
  const turns: unknown[][] = [];
  const answers: unknown[] = [];
  const generateObject = vi.fn().mockResolvedValue({
    achieved: true,
    artifacts: [{ idOrUrl: "https://github.com/acme/demo/issues/7" }],
  });
  const statics = MCPOrchestrator as unknown as Record<string, unknown>;
  statics.languageModelProvider = {
    generateTextWithTools: vi.fn(async (messages: unknown[]) => {
      turns.push([...messages]);
      return answers.shift();
    }),
    generateObject,
  };
  statics.mcpServerManager = {
    collectToolsWithServerPrefixAsync: vi.fn().mockResolvedValue({ [CREATE_ISSUE]: { execute } }),
    getWhitelistWithServerPrefixAsync: vi.fn().mockResolvedValue([CREATE_ISSUE, "GitHub__gone"]),
  };
  const orchestrator = Object.create(MCPOrchestrator.prototype) as MCPOrchestrator;
  return { orchestrator, turns, answers, generateObject };
}

const created = {
  content: [{ type: "text", text: "https://github.com/acme/demo/issues/7" }],
};

describe("MCPOrchestrator tool errors", () => {
  it("tells the model about a failed call, so that it can recover", async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(created);
    const { orchestrator, turns, answers } = makeOrchestrator(execute);
    answers.push(toolTurn(CREATE_ISSUE), toolTurn(CREATE_ISSUE), finalTurn);
    const onStep = vi.fn();

    const result = await orchestrator.manualLoopAsync("t", undefined, { onStep });

    expect(turns[1]).toContainEqual({
      role: "tool",
      content: [
        expect.objectContaining({
          type: "tool-result",
          toolCallId: "call-1",
          output: { type: "error-text", value: expect.stringContaining("fetch failed") },
        }),
      ],
    });
    expect(onStep).toHaveBeenCalledWith({
      type: "tool_result",
      toolName: CREATE_ISSUE,
      error: "fetch failed",
    });
    expect(result.backlogActionSucceeded).toBe(true);
  });

  it("does not count a failed call as success", async () => {
    const { orchestrator, answers, generateObject } = makeOrchestrator(
      vi.fn().mockRejectedValue(new TypeError("fetch failed")),
    );
    answers.push(toolTurn(CREATE_ISSUE), finalTurn);

    const result = await orchestrator.manualLoopAsync("t", undefined, {});

    expect(result.backlogActionSucceeded).toBe(false);
    expect(generateObject).not.toHaveBeenCalled();
  });

  it("does not show an error for a call that succeeded without any output", async () => {
    const { orchestrator, answers } = makeOrchestrator(vi.fn().mockResolvedValue({ content: [] }));
    answers.push(toolTurn(CREATE_ISSUE), finalTurn);
    const onStep = vi.fn();

    await orchestrator.manualLoopAsync("t", undefined, { onStep });

    expect(onStep).not.toHaveBeenCalledWith(expect.objectContaining({ error: expect.anything() }));
  });

  it("answers a call to a tool that does not exist, because every call needs a result", async () => {
    const { orchestrator, turns, answers } = makeOrchestrator(vi.fn());
    answers.push(toolTurn("GitHub__gone"), finalTurn);

    await orchestrator.manualLoopAsync("t", undefined, {});

    expect(turns[1]).toContainEqual(expect.objectContaining({ role: "tool" }));
  });

  it("still ends the run when the call failed because the run was aborted", async () => {
    const controller = new AbortController();
    const { orchestrator, turns, answers } = makeOrchestrator(
      vi.fn().mockImplementation(async () => {
        controller.abort();
        throw new Error("aborted");
      }),
    );
    answers.push(toolTurn(CREATE_ISSUE), finalTurn);

    await expect(
      orchestrator.manualLoopAsync("t", undefined, { signal: controller.signal }),
    ).rejects.toThrow();

    expect(turns).toHaveLength(1);
  });
});
