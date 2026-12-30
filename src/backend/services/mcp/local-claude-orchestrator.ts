import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FrontDoorTools } from "../../../shared/cli-bridge/front-door-server";
import { CLI_BRIDGE_HOST } from "../../../shared/cli-bridge/protocol";
import type { ToolApprovalMode } from "../../../shared/types/user-settings";
import { AppError, codedMessage } from "../../../shared/utils/app-error";
import { VIDEO_LINK_EMBEDDING_RULES } from "../../constants/prompts";
import { getDurationParts } from "../../utils/duration-utils";
import type { VideoUploadResult } from "../auth/types";
import type { FrontDoorConnection } from "../cli-bridge/cli-bridge-server";
import type { IProcessSpawner } from "../process/process-spawner";
import { UserSettingsStorage } from "../storage/user-settings-storage";
import { UserInteractionService } from "../user-interaction/user-interaction-service";
import {
  type IBacklogOrchestrator,
  judgeBacklogOutcome,
  type ManualLoopOptions,
  type MCPLoopResult,
  type MCPTerminationReason,
  type OutcomeJudgeProvider,
  type ToolActivity,
} from "./backlog-orchestrator";
import { LanguageModelProvider } from "./language-model-provider";
import { MCPServerManager } from "./mcp-server-manager";
import { McpToolBridge, type ToolApprovalGate, type ToolBridgeManager } from "./mcp-tool-bridge";
import { orchestratorSystemPrompt } from "./prompts";

/** Default safety cap on tool iterations when the caller doesn't supply one (mirrors the OpenAI loop). */
const DEFAULT_MAX_TOOL_ITERATIONS = 20;

/**
 * Wall-clock cap on a single headless `claude -p` run. `--max-turns` bounds the number of agent
 * TURNS, but a tool stalled on I/O (a hung MCP server, a network stall) never advances a turn, so
 * that cap never trips and the awaited Promise would hang EXECUTING_TASK forever. This timeout
 * kills the child and rejects with a clear message so a stuck run surfaces instead of hanging.
 * It only applies when the caller passes no `signal`: a caller that does enforces its own limit,
 * and knows how long the run was merely waiting for the user.
 * Overridable via `LOCAL_CLAUDE_RUN_TIMEOUT_MS` for slow environments / long-running tools.
 */
const DEFAULT_RUN_TIMEOUT_MS = Number(process.env.LOCAL_CLAUDE_RUN_TIMEOUT_MS ?? 10 * 60 * 1000);

/**
 * How long Claude lets one tool call stay silent. A call that needs approval waits for the user, and
 * Claude's default gives up after 5 minutes. The app's own time limit still ends a stuck run.
 */
const TOOL_CALL_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * Default spawner for the `claude` CLI. On Windows, an npm-global install of `@anthropic-ai/claude-code`
 * places a `claude.cmd`/`claude.ps1` shim on PATH (no `.exe`), and Node's `child_process.spawn` cannot
 * launch a `.cmd`/`.ps1` shim without `shell: true` — it throws ENOENT, which would make a user who
 * genuinely has Claude Code installed see a false "not found". So spawn through the shell on win32.
 * (ffmpeg-service can use the plain spawner because it launches an absolute bundled binary, never a
 * bare PATH name.)
 */
const defaultClaudeSpawner: IProcessSpawner = {
  spawn: (command, args) =>
    spawn(command, args, {
      shell: process.platform === "win32",
      env: withLocalhostUnproxied(process.env),
    }),
};

/**
 * Ends the process and everything it started. On Windows `child.kill()` would only end the shell that
 * `defaultClaudeSpawner` needs there, and leave Claude itself running.
 */
export function killProcessTree(child: ChildProcess): void {
  if (process.platform !== "win32" || child.pid === undefined) {
    child.kill();
    return;
  }
  // Once the process is gone, Windows can give its id to another program.
  if (child.exitCode !== null || child.signalCode !== null) return;
  spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on(
    "error",
    () => child.kill(),
  );
}

/** Claude Code sends plain HTTP through the user's proxy too, which cannot reach this machine. */
export function withLocalhostUnproxied(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const existing = env.NO_PROXY ?? env.no_proxy;
  const noProxy = existing ? `${existing},${CLI_BRIDGE_HOST}` : CLI_BRIDGE_HOST;
  return { ...env, NO_PROXY: noProxy, no_proxy: noProxy };
}

/** Claude Code's `--mcp-config` JSON entry for one HTTP server. */
interface ClaudeHttpServer {
  type: "http";
  url: string;
  headers?: Record<string, string>;
  timeout: number;
}

export interface ClaudeMcpConfigFile {
  mcpServers: Record<string, ClaudeHttpServer>;
}

/** Fixed MCP server key for the single front-door. Tools appear as `mcp__yakshaver__<Server__tool>`. */
export const YAKSHAVER_MCP_SERVER_KEY = "yakshaver";

/** The prefix Claude Code prepends to every front-door tool, e.g. `mcp__yakshaver__GitHub__issue`. */
const FRONT_DOOR_TOOL_PREFIX = `mcp__${YAKSHAVER_MCP_SERVER_KEY}__`;

/**
 * Strip the `mcp__yakshaver__` front-door prefix so the real server-prefixed name (`Server__tool`)
 * is what the judge, tool activity, and UI see — Claude reports tools by their front-door name, but
 * everything downstream expects the same `Server__tool` names the OpenAI loop uses. Non-front-door
 * names (Claude built-ins like `Read`) are returned unchanged.
 */
export function stripFrontDoorPrefix(toolName: string): string {
  return toolName.startsWith(FRONT_DOOR_TOOL_PREFIX)
    ? toolName.slice(FRONT_DOOR_TOOL_PREFIX.length)
    : toolName;
}

/** The MCPServerManager surface the run needs: its tools and which of them need no approval. */
export type OrchestratorServerManager = ToolBridgeManager;

/** Opens the front-door that serves a run's tools to Claude. Injectable for tests. */
export type FrontDoorOpener = (
  tools: FrontDoorTools,
) => FrontDoorConnection | Promise<FrontDoorConnection>;

/** Lazily imports the bridge server, so unit tests never load it. */
const openBridgeFrontDoor: FrontDoorOpener = async (tools) => {
  const { CliBridgeServer } = await import("../cli-bridge/cli-bridge-server");
  return CliBridgeServer.getInstance().openFrontDoor(tools);
};

/**
 * Drives the backlog-creation step with a local headless `claude -p` process instead of the
 * in-process OpenAI loop.
 *
 * Claude gets a SINGLE `--mcp-config` entry — the `yakshaver` MCP front-door (#915) — which the
 * running app serves over HTTP on its localhost bridge, with the app's full aggregated toolset
 * (including internal/in-memory servers). Because the tools run inside the app, a tool that is not
 * whitelisted is approved in the same dialog as with the OpenAI loop. It streams `stream-json`
 * events to `onStep` and reuses the shared `judgeBacklogOutcome` on the collected tool results.
 */
export class LocalClaudeOrchestrator implements IBacklogOrchestrator {
  // Storage deps are resolved lazily — only when actually needed — so constructing the orchestrator
  // (and the argv/config unit tests that do) never touches the electron-backed singletons.
  constructor(
    private readonly claudeCommand: string = "claude",
    private readonly spawner: IProcessSpawner = defaultClaudeSpawner,
    private readonly serverManager: OrchestratorServerManager | null = null,
    private readonly openFrontDoor: FrontDoorOpener = openBridgeFrontDoor,
    private readonly settingsStorage: Pick<UserSettingsStorage, "getSettingsAsync"> | null = null,
    private readonly judgeProvider: OutcomeJudgeProvider | null = null,
    private readonly runTimeoutMs: number = DEFAULT_RUN_TIMEOUT_MS,
  ) {}

  private getSettingsStorage(): Pick<UserSettingsStorage, "getSettingsAsync"> {
    return this.settingsStorage ?? UserSettingsStorage.getInstance();
  }

  /** Verifies the `claude` CLI is reachable; throws a user-actionable error if not. */
  public async ensureClaudeAvailable(): Promise<void> {
    const { ok, spawnError } = await new Promise<{ ok: boolean; spawnError?: Error }>((resolve) => {
      let child: ChildProcess;
      try {
        child = this.spawner.spawn(this.claudeCommand, ["--version"]);
      } catch (error) {
        resolve({
          ok: false,
          spawnError: error instanceof Error ? error : new Error(String(error)),
        });
        return;
      }
      // An `error` event (e.g. ENOENT) means we could not launch the binary at all.
      child.on("error", (error: Error) => resolve({ ok: false, spawnError: error }));
      // A non-zero exit means the binary launched but reported a problem (not a PATH miss).
      child.on("close", (code) => resolve({ ok: code === 0, spawnError: undefined }));
    });

    if (ok) return;

    // Distinguish "couldn't launch the process at all" (PATH miss / unlaunchable shim) from
    // "launched but exited non-zero" so the message points at the real cause.
    if (spawnError) {
      throw new AppError("claude.launchFailed", { detail: spawnError.message });
    }
    throw new AppError("claude.versionCheckFailed");
  }

  public async manualLoopAsync(
    videoTranscription: string,
    videoUploadResult?: VideoUploadResult,
    options: ManualLoopOptions = {},
  ): Promise<MCPLoopResult> {
    await this.ensureClaudeAvailable();

    const manager = this.serverManager ?? (await MCPServerManager.getInstanceAsync());
    const settingsStorage = this.getSettingsStorage();
    const approvalMode = (await settingsStorage.getSettingsAsync()).toolApprovalMode;

    const systemPrompt = this.buildSystemPrompt(
      options.projectMetaData,
      options.desktopAgentProjectPrompt,
      videoUploadResult,
      options.videoFilePath,
    );

    // Aborted when the user presses Stop in an approval dialog, and when the run has ended.
    const stop = new AbortController();
    // Covers the caller's time limit as well.
    const endSignal = options.signal ? AbortSignal.any([stop.signal, options.signal]) : stop.signal;
    const toolBridge = new McpToolBridge(
      manager,
      settingsStorage,
      this.createApprovalGate(options, stop, endSignal),
    );
    // `serverFilter` (the project's selected servers) restricts both the LISTED and the CALLABLE
    // tools to that project.
    const frontDoor = await this.openFrontDoor({
      listTools: () => toolBridge.listTools(options.serverFilter),
      callTool: (name, args) => toolBridge.callTool(name, args, options.serverFilter, endSignal),
    });

    const tmpConfigPath = join(tmpdir(), `yakshaver-mcp-${randomUUID()}.json`);
    const tmpPromptPath = join(tmpdir(), `yakshaver-sysprompt-${randomUUID()}.txt`);
    try {
      // The MCP config carries the run's bearer token, so write it owner-read/write only
      // (0600). Without this, Node defaults to 0644 and `tmpdir()` is a world-readable shared dir
      // on POSIX, so any local user could read the token for the lifetime of the run.
      await fs.writeFile(tmpConfigPath, JSON.stringify(this.buildMcpConfig(frontDoor), null, 2), {
        encoding: "utf8",
        mode: 0o600,
      });
      await fs.writeFile(tmpPromptPath, systemPrompt, { encoding: "utf8", mode: 0o600 });

      const argv = this.buildArgv(
        tmpConfigPath,
        tmpPromptPath,
        approvalMode,
        options.maxToolIterations ?? DEFAULT_MAX_TOOL_ITERATIONS,
      );
      return await this.runClaude(argv, videoTranscription, options, stop.signal);
    } finally {
      // Closes a dialog that is still open, so that approving it cannot file an item any more.
      stop.abort();
      frontDoor.close();
      await Promise.all([
        fs.unlink(tmpConfigPath).catch(() => {
          /* best-effort cleanup */
        }),
        fs.unlink(tmpPromptPath).catch(() => {
          /* best-effort cleanup */
        }),
      ]);
    }
  }

  /** Asks the user about each tool that is not whitelisted, like the OpenAI loop does. */
  private createApprovalGate(
    options: ManualLoopOptions,
    stop: AbortController,
    endSignal: AbortSignal,
  ): ToolApprovalGate {
    const refuse = (error: string) => ({ ok: false, notApproved: true, error }) as const;
    const hasEnded = () => endSignal.aborted;

    const askUser: ToolApprovalGate = async (toolName, args) => {
      if (hasEnded()) return refuse("The run has ended.");

      const askForApproval = () =>
        UserInteractionService.getInstance().requestToolApproval(toolName, args, {
          message: `Approval required to run ${toolName}`,
          shaveId: options.shaveId,
          signal: endSignal,
        });
      const decision = await (options.waitForUser?.(askForApproval) ?? askForApproval());
      if (hasEnded()) return refuse("The run has ended.");

      if (decision.kind === "deny_stop") {
        const feedback = decision.feedback?.trim();
        options.onStep?.({
          type: "tool_denied",
          toolName,
          args,
          ...(feedback
            ? codedMessage("step.toolCancelledWithFeedback", { feedback })
            : codedMessage("step.toolCancelled")),
        });
        stop.abort();
        return refuse("The user stopped the run.");
      }

      if (decision.kind === "request_changes") {
        const feedback = decision.feedback.trim();
        options.onStep?.({
          type: "tool_denied",
          toolName,
          args,
          ...(feedback
            ? codedMessage("step.feedback", { feedback })
            : codedMessage("step.changesRequested")),
        });
        return refuse(
          `The user asked for changes before this runs. ${feedback ? `Their feedback: ${feedback}. ` : ""}Revise the call or choose a different tool.`,
        );
      }

      return undefined;
    };

    // Claude can call several tools at once, but the UI shows one dialog, so ask one at a time.
    let previous: Promise<unknown> = Promise.resolve();
    return (toolName, args) => {
      const answer = previous.then(() => askUser(toolName, args));
      previous = answer.catch(() => undefined);
      return answer;
    };
  }

  /**
   * Builds the system prompt the same way `MCPOrchestrator` does: base orchestrator prompt +
   * project metadata + project prompt + video info.
   */
  private buildSystemPrompt(
    projectMetaData?: string,
    desktopAgentProjectPrompt?: string,
    videoUploadResult?: VideoUploadResult,
    videoFilePath?: string,
  ): string {
    let systemPrompt = orchestratorSystemPrompt;

    systemPrompt += projectMetaData ? `\n---\nProject Metadata:\n${projectMetaData}` : "";
    systemPrompt += desktopAgentProjectPrompt
      ? `\n---\nProject Prompt:\n${desktopAgentProjectPrompt}`
      : "";

    const videoUrl = videoUploadResult?.data?.url;
    const duration = videoUploadResult?.data?.duration;
    if (videoUrl) {
      const isValidDuration = typeof duration === "number" && duration > 0;
      const videoEmbeddingRules = systemPrompt.includes(VIDEO_LINK_EMBEDDING_RULES)
        ? ""
        : `\n${VIDEO_LINK_EMBEDDING_RULES}`;
      if (isValidDuration) {
        const outputDuration = getDurationParts(duration);
        systemPrompt += `\n\nThis is the uploaded video URL: ${videoUrl}.
Video duration:
- totalSeconds: ${outputDuration.totalSeconds}
- hours: ${outputDuration.hours}
- minutes: ${outputDuration.minutes}
- seconds: ${outputDuration.seconds}
${videoEmbeddingRules}`;
      } else {
        systemPrompt += `\n\nThis is the uploaded video URL: ${videoUrl}.
${videoEmbeddingRules}`;
      }
    }

    if (videoFilePath) {
      systemPrompt += `\n\nVideo file available for screenshot capture: ${videoFilePath}.`;
    }

    return systemPrompt;
  }

  /** Builds the SINGLE-entry `--mcp-config` (#915), pointing at the front-door of this run. */
  public buildMcpConfig({ url, headers }: Omit<FrontDoorConnection, "close">): ClaudeMcpConfigFile {
    return {
      mcpServers: {
        [YAKSHAVER_MCP_SERVER_KEY]: { type: "http", url, headers, timeout: TOOL_CALL_TIMEOUT_MS },
      },
    };
  }

  /**
   * Maps the approval mode to Claude Code's permission flags.
   *
   * - `yolo` → `--permission-mode bypassPermissions` (run every tool immediately).
   * - `ask`/`wait` → `--permission-mode dontAsk` with all front-door tools allowed. The app itself
   *   approves those (see `createApprovalGate`). `dontAsk` denies everything else, such as Claude's
   *   own shell and file tools, because a headless run cannot prompt for them.
   *
   * `--strict-mcp-config` ensures Claude only uses the servers we serialized into `--mcp-config`,
   * ignoring any ambient project `.mcp.json` / `~/.claude` MCP config so the embedded run is
   * deterministic across machines and can't reach servers YakShaver never configured.
   */
  public buildArgv(
    mcpConfigPath: string,
    systemPromptPath: string,
    approvalMode: ToolApprovalMode,
    maxToolIterations: number = DEFAULT_MAX_TOOL_ITERATIONS,
  ): string[] {
    const argv = [
      "-p",
      "--mcp-config",
      mcpConfigPath,
      "--strict-mcp-config",
      "--system-prompt-file",
      systemPromptPath,
      "--output-format",
      "stream-json",
      "--verbose",
      // Mirror the OpenAI loop's iteration safety cap (`maxToolIterations`) so a runaway local
      // run is bounded by the SAME limit; `handleStreamEvent` maps Claude's `error_max_turns` to
      // our `max-iterations` termination reason.
      "--max-turns",
      String(maxToolIterations),
    ];

    if (approvalMode === "yolo") {
      argv.push("--permission-mode", "bypassPermissions");
    } else {
      argv.push("--permission-mode", "dontAsk");
      argv.push("--allowedTools", `mcp__${YAKSHAVER_MCP_SERVER_KEY}`);
    }

    return argv;
  }

  private async runClaude(
    argv: string[],
    videoTranscription: string,
    options: ManualLoopOptions,
    stopSignal: AbortSignal,
  ): Promise<MCPLoopResult> {
    const toolActivity: ToolActivity[] = [];
    // Correlates a tool_use block's opaque id (e.g. `toolu_01ABC...`) back to its real tool name,
    // so the tool_result we record later carries the actual name instead of the opaque id.
    const toolNameById = new Map<string, string>();

    // Reject early if the caller already aborted before we spawned anything.
    if (options.signal?.aborted) {
      throw new Error("Claude Code run was cancelled.");
    }

    const child = this.spawner.spawn(this.claudeCommand, argv);

    // Always emit a first line so the Executing Task box is never empty, even before Claude
    // streams anything (and even when its narration ends up terse).
    options.onStep?.({
      type: "start",
      ...codedMessage("step.claudeStarted"),
    });

    // The orchestrator role is delivered via `--system-prompt` (in argv), so only the transcript
    // goes on stdin as the user turn. Passing it over stdin avoids argv length limits.
    const userPrompt = `video transcription: ${videoTranscription}`;
    // If `claude` dies before/while we write, its stdin pipe closes and the write emits EPIPE on the
    // stdin stream. An unhandled `error` on a stream throws (and would crash the host process), so
    // swallow it here — the real failure is reported by the child's `error`/non-zero `close` paths.
    // (Optional `?.on` guards the unit-test mock whose stdin is a plain `{write,end}` object.)
    child.stdin?.on?.("error", () => {
      /* EPIPE on a dead child — handled via child error/close below */
    });
    child.stdin?.write(userPrompt);
    child.stdin?.end();

    const { finalText, terminationReason } = await new Promise<{
      finalText: string;
      terminationReason: MCPTerminationReason;
    }>((resolve, reject) => {
      let stdoutBuffer = "";
      let stderr = "";
      let finalText = "";
      let terminationReason: MCPTerminationReason = "unknown";
      let settled = false;

      // Kill the spawned child on any terminal path (timeout, abort, error, non-zero exit) so a
      // stalled `claude -p` never lingers as an orphan after we stop awaiting it.
      const killChild = () => {
        try {
          killProcessTree(child);
        } catch {
          /* the child may already be gone — best effort */
        }
      };

      // A wall-clock guard: `--max-turns` bounds turns, not time, so a tool hung on I/O would hang
      // forever. On timeout, kill the child and reject with an actionable message.
      const timeoutMs = this.runTimeoutMs;
      const timeoutId = options.signal
        ? undefined
        : setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            killChild();
            reject(new AppError("claude.timedOut", { seconds: Math.round(timeoutMs / 1000) }));
          }, timeoutMs);

      // Cancellation: when the caller's signal fires, kill the child and reject so an in-flight
      // local run can be aborted the way the OpenAI backend can.
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        killChild();
        reject(new Error("Claude Code run was cancelled."));
      };

      // The user pressed Stop. That is an outcome, not an error, and an item may already exist, so
      // the run still goes through the outcome judge below.
      const onStop = () => {
        if (settled) return;
        settled = true;
        cleanup();
        killChild();
        resolve({ finalText: "Tool execution cancelled by user", terminationReason: "cancelled" });
      };

      const cleanup = () => {
        clearTimeout(timeoutId);
        stopSignal.removeEventListener("abort", onStop);
        options.signal?.removeEventListener("abort", onAbort);
      };
      options.signal?.addEventListener("abort", onAbort);
      stopSignal.addEventListener("abort", onStop);

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let event: ClaudeStreamEvent;
        try {
          event = JSON.parse(trimmed) as ClaudeStreamEvent;
        } catch {
          // Non-JSON lines (e.g. stray logs) are ignored — the stream is newline-delimited JSON.
          return;
        }
        const result = this.handleStreamEvent(event, toolActivity, toolNameById, options.onStep);
        if (result.finalText !== undefined) finalText = result.finalText;
        if (result.terminationReason) terminationReason = result.terminationReason;
      };

      child.stdout?.on("data", (data: Buffer) => {
        stdoutBuffer += data.toString();
        const lines = stdoutBuffer.split("\n");
        // Keep the last (possibly partial) line in the buffer.
        stdoutBuffer = lines.pop() ?? "";
        for (const line of lines) handleLine(line);
      });

      child.stderr?.on("data", (data: Buffer) => {
        stderr += data.toString();
      });

      child.on("error", (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        killChild();
        reject(new AppError("claude.startFailed", { detail: error.message }));
      });

      child.on("close", (code: number | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        // Flush any trailing buffered line.
        if (stdoutBuffer.trim()) handleLine(stdoutBuffer);

        if (code !== 0 && terminationReason === "unknown") {
          // A non-zero exit with no result event is most commonly an auth failure (the headless
          // `claude -p` can't prompt for login, so it exits with an auth error on stderr). Both
          // messages say how to sign in, so the user isn't left with a bare exit code.
          const exitCode = code ?? "unknown";
          reject(
            stderr
              ? new AppError("claude.exitedWithOutput", { exitCode, detail: stderr })
              : new AppError("claude.exited", { exitCode }),
          );
          return;
        }
        resolve({ finalText, terminationReason });
      });
    });

    options.onStep?.({ type: "final_result", message: terminationReason });

    const provider = this.judgeProvider ?? (await this.getJudgeProvider());

    const outcome = await judgeBacklogOutcome(
      provider,
      options.desktopAgentProjectPrompt,
      videoTranscription,
      toolActivity,
      finalText,
    );

    // The success judge (#833) runs on the configured OpenAI/Azure language model — it is NOT
    // driven by Claude. If a user selected Claude Code to avoid configuring a language model, the
    // judge is unavailable: judgeBacklogOutcome fails CLOSED but flags verificationUnavailable so
    // a run where Claude genuinely filed an item isn't reported with the misleading generic
    // "backlog signed out" copy. Surface the real cause in the step stream too.
    if (outcome.verificationUnavailable) {
      const text =
        "Claude Code created or updated something, but success could NOT be verified because no " +
        "OpenAI/Azure language model is configured — Claude Code orchestration still needs a " +
        "configured language model to verify the outcome. Check your backlog before re-running " +
        "(to avoid duplicates), and configure a language model in Settings to confirm success.";
      options.onStep?.({ type: "reasoning", reasoning: JSON.stringify({ type: "text", text }) });
      console.warn(`[LocalClaudeOrchestrator] ${text}`);
    }

    return {
      text: finalText,
      backlogActionSucceeded: outcome.achieved,
      artifacts: outcome.artifacts,
      terminationReason,
      verificationUnavailable: outcome.verificationUnavailable,
    };
  }

  /**
   * Translates one Claude Code stream-json event into the UI's `MCPStep` progress events (the
   * same shape the OpenAI loop emits) and records tool calls/results for the outcome judge.
   */
  private handleStreamEvent(
    event: ClaudeStreamEvent,
    toolActivity: ToolActivity[],
    toolNameById: Map<string, string>,
    onStep?: ManualLoopOptions["onStep"],
  ): { finalText?: string; terminationReason?: MCPTerminationReason } {
    // Assistant turn: may carry text and/or tool_use blocks.
    if (event.type === "assistant" && event.message?.content) {
      for (const block of event.message.content) {
        if (block.type === "text" && block.text) {
          // The UI's <ReasoningStep> JSON.parses `reasoning` and renders `parsed.text` — matching
          // how the OpenAI loop emits it. Wrap Claude's raw text the same way; emitting a bare
          // string would fail that parse and render a BLANK reasoning box (the root cause of the
          // sparse Executing Task box under the local-claude backend).
          onStep?.({
            type: "reasoning",
            reasoning: JSON.stringify({ type: "text", text: block.text }),
          });
        } else if (block.type === "tool_use") {
          // Claude reports the front-door tool name (`mcp__yakshaver__Server__tool`); strip the
          // prefix once here so both the id->name map (used by the judge) and the UI step carry the
          // real `Server__tool` name.
          const toolName = stripFrontDoorPrefix(block.name ?? "unknown");
          // Remember which tool this opaque id belongs to so the matching tool_result (which only
          // carries the id) can be recorded under the real tool name.
          if (block.id) toolNameById.set(block.id, toolName);
          onStep?.({
            type: "tool_call",
            toolName,
            args: block.input,
          });
        }
      }
      return {};
    }

    // User turn carries tool_result blocks (Claude reports tool outputs as a user message).
    if (event.type === "user" && event.message?.content) {
      for (const block of event.message.content) {
        if (block.type === "tool_result") {
          const resultText = extractToolResultText(block.content);
          const ok = block.is_error !== true;
          // `tool_use_id` is the opaque correlation id of the originating tool_use block, NOT the
          // tool name. Resolve it back to the real name so the judge and logs see meaningful names.
          const toolName =
            (block.tool_use_id ? toolNameById.get(block.tool_use_id) : undefined) ??
            block.tool_use_id ??
            "unknown";
          toolActivity.push({
            toolName,
            ok,
            resultText: resultText.slice(0, 8000),
          });
          onStep?.({ type: "tool_result", result: block.content });
        }
      }
      return {};
    }

    // Terminal result event: carries the final text + how the run ended.
    if (event.type === "result") {
      const finalText = event.result ?? "";
      const terminationReason: MCPTerminationReason =
        event.subtype === "success"
          ? "stop"
          : event.subtype === "error_max_turns"
            ? "max-iterations"
            : "unknown";
      return { finalText, terminationReason };
    }

    return {};
  }

  private async getJudgeProvider(): Promise<OutcomeJudgeProvider | null> {
    try {
      return await LanguageModelProvider.getInstance();
    } catch (error) {
      console.warn("[LocalClaudeOrchestrator] judge provider unavailable", error);
      return null;
    }
  }
}

/** A loose view of the Claude Code stream-json events we care about. */
interface ClaudeStreamEvent {
  type: "assistant" | "user" | "result" | "system" | string;
  subtype?: string;
  result?: string;
  message?: {
    content?: Array<{
      type: string;
      id?: string;
      text?: string;
      name?: string;
      input?: unknown;
      tool_use_id?: string;
      is_error?: boolean;
      content?: unknown;
    }>;
  };
}

/** Tool results in stream-json may be a string or an array of `{type:"text", text}` blocks. */
function extractToolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) =>
        item && typeof item === "object" && "text" in item
          ? String((item as { text?: unknown }).text ?? "")
          : "",
      )
      .filter(Boolean)
      .join("\n\n");
  }
  if (content && typeof content === "object") return JSON.stringify(content);
  return "";
}
