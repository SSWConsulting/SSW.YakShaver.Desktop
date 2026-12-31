import { type ChildProcess, spawn as spawnProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import type { ToolSet } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The orchestrator pulls electron in transitively via LanguageModelProvider; stub it so the
// real control flow runs in a plain node test environment.
vi.mock("electron", () => ({
  BrowserWindow: { getAllWindows: vi.fn().mockReturnValue([]) },
}));
vi.mock("../../utils/error-utils", () => ({
  formatAndReportError: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
}));
const requestToolApproval = vi.hoisted(() => vi.fn());
vi.mock("../user-interaction/user-interaction-service", () => ({
  UserInteractionService: { getInstance: () => ({ requestToolApproval }) },
}));

import type { FrontDoorTools } from "../../../shared/cli-bridge/front-door-server";
import type { ToolCallResult } from "../../../shared/cli-bridge/protocol";
import type { MCPStep } from "../../../shared/types/mcp";
import type { ToolApprovalMode } from "../../../shared/types/user-settings";
// vi.mock calls above are hoisted, so this static import sees the stubbed modules.
import type { ManualLoopOptions } from "./backlog-orchestrator";
import { killProcessTree, withLocalhostUnproxied } from "./claude-process";
import {
  LocalClaudeOrchestrator,
  type OrchestratorServerManager,
  stripFrontDoorPrefix,
  YAKSHAVER_MCP_SERVER_KEY,
} from "./local-claude-orchestrator";

type MockChild = ChildProcess & {
  stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
};

function createMockChild(): MockChild {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.stdin = { write: vi.fn(), end: vi.fn() };
  return proc as unknown as MockChild;
}

/**
 * A spawner that returns a `--version` child first (success), then the run child. The run child's
 * scripted stream is emitted right after the run child is returned (a tick later), guaranteeing the
 * orchestrator has attached its stdout/close listeners before any event fires — no race.
 */
function makeSpawner(versionExitCode: number, runChild: MockChild, runScript?: () => void) {
  const versionChild = createMockChild();
  const spawn = vi.fn((_cmd: string, args: string[]) => {
    if (args.includes("--version")) {
      setImmediate(() => versionChild.emit("close", versionExitCode));
      return versionChild;
    }
    if (runScript) setImmediate(runScript);
    return runChild;
  });
  return { spawn };
}

const runTool = vi.fn();

/** A manager mock with one GitHub tool, whitelisted or not. */
function makeManager(whitelist: string[] = []): OrchestratorServerManager {
  const tools = { GitHub__create_issue: { execute: runTool } } as unknown as ToolSet;
  return {
    getWhitelistWithServerPrefixAsync: vi.fn().mockResolvedValue(whitelist),
    collectToolsForSelectedServersAsync: vi.fn().mockResolvedValue(tools),
  };
}

function makeSettings(mode: ToolApprovalMode) {
  return { getSettingsAsync: vi.fn().mockResolvedValue({ toolApprovalMode: mode }) };
}

const CONNECTION = { url: "http://127.0.0.1:8765/mcp", headers: { Authorization: "Bearer tok" } };
const closeFrontDoor = vi.fn();
let frontDoorTools: FrontDoorTools;

/** Stands in for the bridge: keeps the tools of the run, so a test can call them like Claude does. */
const frontDoor = vi.fn((tools: FrontDoorTools) => {
  frontDoorTools = tools;
  return { ...CONNECTION, close: closeFrontDoor };
});

describe("LocalClaudeOrchestrator", () => {
  let runChild: MockChild;

  beforeEach(() => {
    runChild = createMockChild();
    requestToolApproval.mockReset();
    closeFrontDoor.mockReset();
    runTool.mockReset().mockResolvedValue("created");
  });

  describe("claude availability", () => {
    it("throws a clear error when `claude` is not found (--version fails)", async () => {
      const { spawn } = makeSpawner(/* versionExitCode */ 127, runChild);
      const orch = new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        makeManager(),
        frontDoor,
        makeSettings("ask"),
        { generateObject: vi.fn() },
      );

      await expect(orch.manualLoopAsync("transcript", undefined, {})).rejects.toThrow(
        /Claude Code CLI was found but `claude --version` exited with an error/,
      );
    });

    it("throws a clear error when spawning `claude --version` errors (ENOENT)", async () => {
      const versionChild = createMockChild();
      const spawn = vi.fn((_cmd: string, args: string[]) => {
        if (args.includes("--version")) {
          setImmediate(() => versionChild.emit("error", new Error("spawn ENOENT")));
          return versionChild;
        }
        return runChild;
      });
      const orch = new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        makeManager(),
        frontDoor,
        makeSettings("ask"),
        { generateObject: vi.fn() },
      );

      await expect(orch.manualLoopAsync("t", undefined, {})).rejects.toThrow(
        /Claude Code CLI could not be launched/,
      );
    });
  });

  it("points Claude at the running app over HTTP, without starting a second process", () => {
    // Packaged builds turn off Electron's RunAsNode fuse, so the app cannot run the CLI itself.
    expect(new LocalClaudeOrchestrator().buildMcpConfig(CONNECTION)).toEqual({
      mcpServers: {
        [YAKSHAVER_MCP_SERVER_KEY]: expect.objectContaining({ type: "http", ...CONNECTION }),
      },
    });
  });

  it("lets a tool call wait for approval longer than Claude's 5 minute default", () => {
    const { mcpServers } = new LocalClaudeOrchestrator().buildMcpConfig(CONNECTION);

    expect(mcpServers[YAKSHAVER_MCP_SERVER_KEY].timeout).toBeGreaterThan(60 * 60_000);
  });

  it("keeps localhost out of the user's proxy, next to the exceptions they already have", () => {
    expect(withLocalhostUnproxied({ HTTP_PROXY: "http://proxy" })).toEqual({
      HTTP_PROXY: "http://proxy",
      NO_PROXY: "127.0.0.1",
      no_proxy: "127.0.0.1",
    });
    expect(withLocalhostUnproxied({ no_proxy: "corp.local" }).NO_PROXY).toBe(
      "corp.local,127.0.0.1",
    );
  });

  describe("tool approval", () => {
    const CREATE = "GitHub__create_issue";

    /** Runs the orchestrator and lets `useTools` act as Claude while the run is open. */
    async function runWithTools(
      useTools: () => Promise<void>,
      {
        whitelist = [],
        manager = makeManager(whitelist),
        mode = "ask",
        options = {},
      }: {
        whitelist?: string[];
        manager?: OrchestratorServerManager;
        mode?: ToolApprovalMode;
        options?: ManualLoopOptions;
      } = {},
    ) {
      const finish = () => {
        runChild.stdout?.emit(
          "data",
          Buffer.from(`${JSON.stringify({ type: "result", subtype: "success", result: "ok" })}\n`),
        );
        runChild.emit("close", 0);
      };
      const { spawn } = makeSpawner(0, runChild, () => void useTools().then(finish));
      const orch = new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        manager,
        frontDoor,
        makeSettings(mode),
        { generateObject: vi.fn() },
      );
      return orch.manualLoopAsync("t", undefined, options);
    }

    it("runs a whitelisted tool without asking", async () => {
      await runWithTools(
        async () => {
          await frontDoorTools.callTool(CREATE, { title: "Bug" });
        },
        { whitelist: [CREATE] },
      );

      expect(runTool).toHaveBeenCalledWith({ title: "Bug" }, expect.anything());
      expect(requestToolApproval).not.toHaveBeenCalled();
    });

    it("asks the user about any other tool, outside the time limit, and runs it once approved", async () => {
      requestToolApproval.mockResolvedValue({ kind: "approve" });
      const waitForUser = vi.fn();
      let result: ToolCallResult | undefined;

      await runWithTools(
        async () => {
          result = await frontDoorTools.callTool(CREATE, { title: "Bug" });
        },
        { options: { shaveId: "shave-1", waitForUser } },
      );

      expect(requestToolApproval).toHaveBeenCalledWith(
        CREATE,
        { title: "Bug" },
        expect.objectContaining({ shaveId: "shave-1", waitForUser }),
      );
      expect(result).toEqual({ ok: true, result: "created" });
    });

    it("lists the tools of the servers once per run, because every listing asks them again", async () => {
      const manager = makeManager([CREATE]);
      const collect = vi.mocked(manager.collectToolsForSelectedServersAsync);
      collect.mockRejectedValueOnce(new Error("offline"));
      collect.mockResolvedValue({ [CREATE]: { execute: runTool } } as unknown as ToolSet);
      let results: ToolCallResult[] = [];

      await runWithTools(
        async () => {
          results = [
            await frontDoorTools.callTool(CREATE, {}),
            await frontDoorTools.callTool(CREATE, {}),
            await frontDoorTools.callTool(CREATE, {}),
          ];
        },
        { manager },
      );

      expect(results.map(({ ok }) => ok)).toEqual([false, true, true]);
      expect(collect).toHaveBeenCalledTimes(2);
    });

    it("passes the user's feedback back to Claude instead of running the tool", async () => {
      requestToolApproval.mockResolvedValue({ kind: "request_changes", feedback: "wrong repo" });
      let result: ToolCallResult | undefined;

      await runWithTools(async () => {
        result = await frontDoorTools.callTool(CREATE, {});
      });

      expect(result).toMatchObject({ ok: false, notApproved: true });
      expect(result).toHaveProperty("error", expect.stringContaining("wrong repo"));
      expect(runTool).not.toHaveBeenCalled();
    });

    it("ends the run as cancelled when the user stops it, and asks nothing further", async () => {
      requestToolApproval.mockResolvedValue({ kind: "deny_stop" });
      runChild.kill = vi.fn();

      const result = await runWithTools(async () => {
        await Promise.all([
          frontDoorTools.callTool(CREATE, {}),
          frontDoorTools.callTool(CREATE, {}),
        ]);
        await new Promise(() => {});
      });

      expect(result).toMatchObject({
        backlogActionSucceeded: false,
        terminationReason: "cancelled",
      });
      expect(requestToolApproval).toHaveBeenCalledOnce();
      expect(runTool).not.toHaveBeenCalled();
      expect(runChild.kill).toHaveBeenCalled();
    });

    it("asks one question at a time, because the UI shows a single dialog", async () => {
      let open = 0;
      let mostOpen = 0;
      requestToolApproval.mockImplementation(async () => {
        open += 1;
        mostOpen = Math.max(mostOpen, open);
        await new Promise((resolve) => setTimeout(resolve, 5));
        open -= 1;
        return { kind: "approve" };
      });

      await runWithTools(async () => {
        await Promise.all([
          frontDoorTools.callTool(CREATE, {}),
          frontDoorTools.callTool(CREATE, {}),
        ]);
      });

      expect(runTool).toHaveBeenCalledTimes(2);
      expect(mostOpen).toBe(1);
    });

    it("runs nothing when the user approves after Claude has already exited", async () => {
      let approve: ((decision: { kind: "approve" }) => void) | undefined;
      let signal: AbortSignal | undefined;
      requestToolApproval.mockImplementation((_tool, _args, options) => {
        signal = options.signal;
        return new Promise((resolve) => {
          approve = resolve;
        });
      });
      let call: Promise<ToolCallResult> | undefined;

      await runWithTools(async () => {
        call = frontDoorTools.callTool(CREATE, {});
        await vi.waitFor(() => expect(requestToolApproval).toHaveBeenCalled());
      });
      expect(signal?.aborted).toBe(true);
      approve?.({ kind: "approve" });

      expect(await call).toMatchObject({ ok: false, notApproved: true });
      expect(runTool).not.toHaveBeenCalled();
    });

    it("does not start a whitelisted tool that was still being prepared when the user stopped", async () => {
      const ALLOWED = "GitHub__add_comment";
      const runAllowed = vi.fn();
      const manager = makeManager([ALLOWED]);
      let finishPreparing: ((whitelist: string[]) => void) | undefined;
      vi.mocked(manager.collectToolsForSelectedServersAsync).mockResolvedValue({
        [CREATE]: { execute: runTool },
        [ALLOWED]: { execute: runAllowed },
      } as unknown as ToolSet);
      vi.mocked(manager.getWhitelistWithServerPrefixAsync)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishPreparing = resolve;
            }),
        )
        .mockResolvedValue([ALLOWED]);
      requestToolApproval.mockResolvedValue({ kind: "deny_stop" });
      runChild.kill = vi.fn();
      let allowedCall: Promise<ToolCallResult> | undefined;
      const { spawn } = makeSpawner(0, runChild, () => {
        allowedCall = frontDoorTools.callTool(ALLOWED, {});
        void frontDoorTools.callTool(CREATE, {});
      });

      await new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        manager,
        frontDoor,
        makeSettings("ask"),
        { generateObject: vi.fn() },
      ).manualLoopAsync("t");
      finishPreparing?.([ALLOWED]);

      expect(await allowedCall).toMatchObject({ ok: false });
      expect(runAllowed).not.toHaveBeenCalled();
    });

    it.each(["stop", "timeout"])("aborts a tool that is already running on %s", async (reason) => {
      const caller = new AbortController();
      let toolSignal: AbortSignal | undefined;
      runTool.mockImplementationOnce((_args, options) => {
        toolSignal = options.abortSignal;
        return new Promise(() => {});
      });
      runChild.kill = vi.fn();
      requestToolApproval.mockResolvedValueOnce({ kind: "approve" });
      requestToolApproval.mockResolvedValueOnce({ kind: "deny_stop" });

      const run = runWithTools(
        async () => {
          void frontDoorTools.callTool(CREATE, {});
          await vi.waitFor(() => expect(toolSignal).toBeDefined());
          if (reason === "timeout") caller.abort();
          else void frontDoorTools.callTool(CREATE, {});
          await new Promise(() => {});
        },
        { options: { signal: caller.signal } },
      );
      await run.catch(() => undefined);

      expect(toolSignal?.aborted).toBe(true);
    });

    it("closes the front door when the run ends, so nothing can be filed afterwards", async () => {
      await runWithTools(async () => {
        expect(closeFrontDoor).not.toHaveBeenCalled();
      });

      expect(closeFrontDoor).toHaveBeenCalledOnce();
    });
  });

  it("ends the program inside the shell too, which Windows needs to start Claude", async () => {
    const child = spawnProcess("node", ["-e", "setInterval(Date,1000);console.log(process.pid)"], {
      shell: process.platform === "win32",
    });
    const pid = await new Promise<number>((resolve) => {
      child.stdout.once("data", (data) => resolve(Number(data)));
    });

    killProcessTree(child);

    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 5_000 });
  }, 10_000);

  describe("argv building per approval mode", () => {
    it("always passes --strict-mcp-config + the single --mcp-config", () => {
      const orch = new LocalClaudeOrchestrator();
      const argv = orch.buildArgv("/tmp/cfg.json", "/tmp/prompt.txt", "yolo");
      expect(argv).toEqual(
        expect.arrayContaining([
          "-p",
          "--mcp-config",
          "/tmp/cfg.json",
          "--strict-mcp-config",
          "--output-format",
          "stream-json",
          "--verbose",
        ]),
      );
    });

    it.each([
      "yolo",
      "ask",
      "wait",
    ] as const)("%s -> gives Claude no built-in tool except the one that finds MCP tools", (mode) => {
      const argv = new LocalClaudeOrchestrator().buildArgv("/tmp/cfg", "/tmp/prompt", mode);
      const toolsIndex = argv.indexOf("--tools");
      expect(argv[toolsIndex + 1]).toBe("ToolSearch");
      // `--tools` takes a list, so the next argument must be another option.
      expect(argv[toolsIndex + 2]).toMatch(/^--/);
    });

    it("yolo -> --permission-mode bypassPermissions (no --allowedTools)", () => {
      const orch = new LocalClaudeOrchestrator();
      const argv = orch.buildArgv("/tmp/cfg.json", "/tmp/prompt.txt", "yolo");
      expect(argv).toContain("--permission-mode");
      expect(argv).toContain("bypassPermissions");
      expect(argv).not.toContain("--allowedTools");
    });

    it.each([
      "ask",
      "wait",
    ] as const)("%s -> only the yakshaver tools, because the app asks the user about each of them", (mode) => {
      const argv = new LocalClaudeOrchestrator().buildArgv("/tmp/cfg", "/tmp/prompt", mode);
      expect(argv).not.toContain("bypassPermissions");
      expect(argv[argv.indexOf("--permission-mode") + 1]).toBe("dontAsk");
      expect(argv[argv.indexOf("--allowedTools") + 1]).toBe("mcp__yakshaver");
    });
  });

  describe("stream-json parsing -> MCPStep sequence + judge", () => {
    /** Builds a closure that emits the given newline-delimited JSON lines then closes the child. */
    function streamScript(child: MockChild, lines: string[], exitCode = 0) {
      return () => {
        for (const line of lines) {
          child.stdout?.emit("data", Buffer.from(`${line}\n`));
        }
        child.emit("close", exitCode);
      };
    }

    it("maps assistant text/tool_use and user tool_result to MCPStep, then judges achieved", async () => {
      const steps: MCPStep[] = [];
      const generateObject = vi.fn().mockResolvedValue({
        achieved: true,
        artifacts: [{ type: "issue", idOrUrl: "https://github.com/o/r/issues/5" }],
        reasoning: "created",
      });

      const lines = [
        JSON.stringify({
          type: "assistant",
          message: { content: [{ type: "text", text: "I'll create an issue." }] },
        }),
        JSON.stringify({
          type: "assistant",
          message: {
            content: [
              {
                type: "tool_use",
                // Real Claude Code stream-json carries an OPAQUE id here, NOT the tool name.
                // Through the single front-door the name is `mcp__yakshaver__<Server>__<tool>`.
                id: "toolu_01ABCdef234567",
                name: "mcp__yakshaver__GitHub__create_issue",
                input: { title: "Bug" },
              },
            ],
          },
        }),
        JSON.stringify({
          type: "user",
          message: {
            content: [
              {
                type: "tool_result",
                // The result references the tool_use block by its opaque id — never by tool name.
                tool_use_id: "toolu_01ABCdef234567",
                content: "Created issue #5: https://github.com/o/r/issues/5",
              },
            ],
          },
        }),
        JSON.stringify({
          type: "result",
          subtype: "success",
          result: "Done! Created issue #5.",
        }),
      ];

      const { spawn } = makeSpawner(0, runChild, streamScript(runChild, lines));
      const orch = new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        makeManager(["GitHub__create_issue"]),
        frontDoor,
        makeSettings("yolo"),
        { generateObject },
      );

      const result = await orch.manualLoopAsync("a bug report", undefined, {
        onStep: (s) => steps.push(s),
      });

      // stdin received the transcript as the user turn (the system prompt goes via argv)
      expect(runChild.stdin.write).toHaveBeenCalled();
      const written = (runChild.stdin.write as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
      expect(written).toContain("video transcription: a bug report");

      const types = steps.map((s) => s.type);
      // A `start` step is always emitted first so the Executing Task box is never empty.
      expect(types[0]).toBe("start");
      expect(types).toContain("reasoning");
      expect(types).toContain("tool_call");
      expect(types).toContain("tool_result");
      expect(types).toContain("final_result");

      // Reasoning is wrapped so the UI's <ReasoningStep> (which JSON.parses + renders .text) shows
      // the text instead of a blank box.
      const reasoningStep = steps.find((s) => s.type === "reasoning");
      expect(reasoningStep?.reasoning).toBeDefined();
      expect(JSON.parse(reasoningStep?.reasoning as string)).toMatchObject({
        text: "I'll create an issue.",
      });

      // The single-front-door prefix is stripped from the displayed tool name so it reads as the
      // real `Server__tool` rather than mis-parsing the server as `mcp`.
      const toolCallStep = steps.find((s) => s.type === "tool_call");
      expect(toolCallStep?.toolName).toBe("GitHub__create_issue");

      expect(generateObject).toHaveBeenCalledTimes(1);
      // The judge must see the human-readable tool name (correlated from the opaque tool_use_id),
      // NOT the raw `toolu_...` id — this is the #833 ground-truth signal. The front-door prefix is
      // stripped so the judge sees the same `Server__tool` name the OpenAI loop uses.
      const judgePrompt = (generateObject as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
      expect(judgePrompt).toContain("GitHub__create_issue");
      expect(judgePrompt).not.toContain("mcp__yakshaver__");
      expect(judgePrompt).not.toContain("toolu_01ABCdef234567");

      expect(result.backlogActionSucceeded).toBe(true);
      expect(result.terminationReason).toBe("stop");
      expect(result.artifacts).toEqual([
        { type: "issue", idOrUrl: "https://github.com/o/r/issues/5" },
      ]);
      expect(result.text).toBe("Done! Created issue #5.");
    });

    it("an errored tool_result is recorded as not-ok, so the judge is not consulted -> not achieved", async () => {
      const generateObject = vi.fn();
      const lines = [
        JSON.stringify({
          type: "user",
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "toolu_01ERRoredcall99",
                is_error: true,
                content: "401 Unauthorized",
              },
            ],
          },
        }),
        JSON.stringify({ type: "result", subtype: "success", result: "Could not create." }),
      ];
      const { spawn } = makeSpawner(0, runChild, streamScript(runChild, lines));
      const orch = new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        makeManager(),
        frontDoor,
        makeSettings("yolo"),
        { generateObject },
      );

      const result = await orch.manualLoopAsync("t", undefined, {});
      expect(generateObject).not.toHaveBeenCalled();
      expect(result.backlogActionSucceeded).toBe(false);
    });

    it("error_max_turns subtype -> terminationReason max-iterations", async () => {
      const lines = [JSON.stringify({ type: "result", subtype: "error_max_turns", result: "" })];
      const { spawn } = makeSpawner(0, runChild, streamScript(runChild, lines));
      const orch = new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        makeManager(),
        frontDoor,
        makeSettings("yolo"),
        { generateObject: vi.fn() },
      );

      const result = await orch.manualLoopAsync("t", undefined, {});
      expect(result.terminationReason).toBe("max-iterations");
    });

    it("rejects when the process exits non-zero before any result event", async () => {
      const failScript = () => {
        runChild.stderr?.emit("data", Buffer.from("boom"));
        runChild.emit("close", 1);
      };
      const { spawn } = makeSpawner(0, runChild, failScript);
      const orch = new LocalClaudeOrchestrator(
        "claude",
        { spawn },
        makeManager(),
        frontDoor,
        makeSettings("yolo"),
        { generateObject: vi.fn() },
      );

      await expect(orch.manualLoopAsync("t", undefined, {})).rejects.toThrow(
        /Claude Code process exited with code 1/,
      );
    });
  });

  describe("stripFrontDoorPrefix", () => {
    it("strips the mcp__yakshaver__ front-door prefix so the real Server__tool remains", () => {
      expect(stripFrontDoorPrefix(`mcp__${YAKSHAVER_MCP_SERVER_KEY}__GitHub__issue_write`)).toBe(
        "GitHub__issue_write",
      );
    });

    it("leaves non-front-door (Claude built-in) tool names unchanged", () => {
      expect(stripFrontDoorPrefix("Read")).toBe("Read");
      expect(stripFrontDoorPrefix("mcp__other__Foo__bar")).toBe("mcp__other__Foo__bar");
    });
  });
});
