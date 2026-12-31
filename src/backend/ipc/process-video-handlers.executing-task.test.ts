import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProgressStage } from "../../shared/types/workflow";

/**
 * How EXECUTING_TASK ends when the run does not produce a work item, driven through the real
 * adapter, timeout guard and state manager. Each of those passed its own unit tests while the
 * stage was left "in_progress" forever after a timeout, so the wiring needs its own coverage.
 */

const testState = vi.hoisted(() => ({
  manualLoopAsync: vi.fn(),
  getConfirmedProjectDetails: vi.fn(),
  uploadVideo: vi.fn(),
  updateShaveStatus: vi.fn(),
  getShaveVideoFilePath: vi.fn(),
  getShaveById: vi.fn(),
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
      testState.handlers.set(channel, handler),
  },
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("../services/telemetry/telemetry-service", () => ({
  TelemetryService: {
    getInstance: () => ({
      trackEvent: vi.fn(),
      trackWorkflowStage: vi.fn(),
      trackError: vi.fn(),
    }),
  },
}));
vi.mock("node:fs", () => ({ default: { existsSync: vi.fn(() => true) } }));
vi.mock("../services/auth/youtube-client", () => ({
  YouTubeClient: {
    getInstance: () => ({ uploadVideo: testState.uploadVideo }),
  },
}));
vi.mock("../services/ffmpeg/ffmpeg-service", () => ({
  FFmpegService: { getInstance: () => ({}) },
}));
vi.mock("../services/video/youtube-service", () => ({
  YouTubeDownloadService: { getInstance: () => ({}) },
}));
vi.mock("../services/shave/shave-service", () => ({
  ShaveService: {
    getInstance: () => ({
      updateShave: vi.fn(),
      getShaveById: testState.getShaveById,
      getShaveVideoSourceInfo: vi.fn(),
      getShaveVideoFilePath: testState.getShaveVideoFilePath,
      updateShaveStatus: testState.updateShaveStatus,
      attachVideoSourceToShave: vi.fn(),
      markShaveVideoFilesAsDeleted: vi.fn(),
    }),
  },
}));
vi.mock("../services/storage/llm-storage", () => ({
  LlmStorage: { getInstance: () => ({ getLLMConfig: vi.fn(() => null) }) },
}));
vi.mock("../services/storage/user-settings-storage", () => ({
  UserSettingsStorage: {
    getInstance: () => ({ getSettingsAsync: vi.fn(() => ({ executingTaskTimeoutMs: 20 })) }),
  },
}));
vi.mock("../services/mcp/language-model-provider", () => ({
  LanguageModelProvider: { getInstance: async () => ({}) },
}));
vi.mock("../services/workflow/prompt-selection-service", () => ({
  PromptSelectionService: {
    getInstance: () => ({ getConfirmedProjectDetails: testState.getConfirmedProjectDetails }),
  },
}));
vi.mock("../services/mcp/mcp-orchestrator", () => ({
  MCPOrchestrator: {
    getInstanceAsync: async () => ({ manualLoopAsync: testState.manualLoopAsync }),
  },
}));
vi.mock("../services/mcp/mcp-server-manager", () => ({
  MCPServerManager: { getInstanceAsync: vi.fn(async () => ({})) },
}));
vi.mock("../utils/error-utils", () => ({
  formatAndReportError: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
  formatErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

import {
  resolveCheckpointData,
  type VideoProcessingContext,
} from "../services/workflow/workflow-retry-service";
import { WorkflowStateManager } from "../services/workflow/workflow-state-manager";
import { IPC_CHANNELS } from "./channels";
import { ProcessVideoIPCHandlers } from "./process-video-handlers";

interface TestableHandler {
  processVideoSource(
    context: VideoProcessingContext,
    workflowManager: WorkflowStateManager,
    startFromStage: ProgressStage,
  ): Promise<{ success: boolean; errorCode?: string }>;
}

const CONTEXT: VideoProcessingContext = {
  filePath: "C:\\temp\\recording.mp4",
  youtubeResult: { success: true, origin: "external" },
};

let shaveCount = 0;

/** Checkpoints are kept per shave, so every test gets a shave of its own. */
function makeManager() {
  shaveCount += 1;
  return new WorkflowStateManager(`executing-task-${shaveCount}`);
}

function resumeExecutingTask(manager: WorkflowStateManager) {
  const handler = new ProcessVideoIPCHandlers() as unknown as TestableHandler;
  return handler.processVideoSource(CONTEXT, manager, ProgressStage.EXECUTING_TASK);
}

describe("EXECUTING_TASK without a work item", () => {
  beforeEach(() => {
    testState.manualLoopAsync.mockReset();
    testState.getConfirmedProjectDetails.mockReset().mockResolvedValue(null);
    // Already has an embed URL, so the #808 backstop is a no-op and stays out of the way.
    testState.getShaveById
      .mockReset()
      .mockReturnValue({ videoEmbedUrl: "https://youtube.com/watch?v=abc" });
  });

  it("marks the stage failed when the run times out, so the UI stops spinning", async () => {
    const manager = makeManager();
    manager.createCheckpoint(ProgressStage.TRANSCRIBING, { transcriptText: "file a bug" });
    manager.createCheckpoint(ProgressStage.SELECTING_PROMPT, { projectDetails: { name: "P" } });
    testState.manualLoopAsync.mockReturnValue(new Promise(() => {}));

    const result = await resumeExecutingTask(manager);

    expect(result.errorCode).toBe("workflow.taskTimedOut");
    const stage = manager.getStepState(ProgressStage.EXECUTING_TASK);
    expect(stage.status).toBe("failed");
    expect(JSON.parse(stage.payload ?? "{}")).toMatchObject({
      errorCode: "workflow.taskTimedOut",
    });
  });

  it("marks the stage failed when a re-run throws", async () => {
    const failStage = vi.spyOn(WorkflowStateManager.prototype, "failStage");
    testState.manualLoopAsync.mockRejectedValue(new Error("Claude Code is not running"));
    new ProcessVideoIPCHandlers();

    const rerun = testState.handlers.get(IPC_CHANNELS.RERUN_TASK);
    const result = await rerun?.({}, "summary", CONTEXT.youtubeResult, "rerun-shave");

    expect(result).toMatchObject({ success: false, error: "Claude Code is not running" });
    expect(failStage).toHaveBeenCalledExactlyOnceWith(
      ProgressStage.EXECUTING_TASK,
      expect.objectContaining({ message: "Claude Code is not running" }),
      { cancelled: false },
    );
    failStage.mockRestore();
  });

  it("keeps what the portal needs to know about the project for a retry", async () => {
    const manager = makeManager();
    manager.createCheckpoint(ProgressStage.TRANSCRIBING, { transcriptText: "file a bug" });
    manager.createCheckpoint(ProgressStage.ANALYZING_TRANSCRIPT, { intermediateOutput: "{}" });
    testState.getConfirmedProjectDetails.mockResolvedValue({
      id: "project-1",
      name: "P",
      projectSource: "remote",
    });
    testState.manualLoopAsync.mockRejectedValue(new Error("fetch failed"));
    const handler = new ProcessVideoIPCHandlers() as unknown as TestableHandler;

    await handler.processVideoSource(CONTEXT, manager, ProgressStage.SELECTING_PROMPT);

    const { projectDetails } = resolveCheckpointData(manager, ProgressStage.EXECUTING_TASK);
    expect(projectDetails).toMatchObject({ id: "project-1", projectSource: "remote" });
  });
});

describe("stopping and retrying a shave from the list", () => {
  const call = (channel: string, ...args: unknown[]) =>
    testState.handlers.get(channel)?.({}, ...args);
  const uploaded = { success: true, origin: "upload", data: { url: "https://youtu.be/abc" } };

  beforeEach(() => {
    testState.updateShaveStatus.mockReset();
    testState.uploadVideo.mockReset();
    testState.getShaveVideoFilePath.mockReset();
    testState.getShaveById.mockReset().mockReturnValue({ videoEmbedUrl: "https://youtu.be/abc" });
    new ProcessVideoIPCHandlers();
  });

  it("stops the run after the step in progress and keeps it retryable", async () => {
    let finishUpload: ((result: unknown) => void) | undefined;
    testState.uploadVideo.mockReturnValue(
      new Promise((resolve) => {
        finishUpload = resolve;
      }),
    );
    const run = call(IPC_CHANNELS.PROCESS_VIDEO_FILE, "C:\\temp\\a.mp4", "stop-shave");
    await vi.waitFor(() => expect(testState.uploadVideo).toHaveBeenCalled());
    expect(testState.updateShaveStatus).toHaveBeenLastCalledWith("stop-shave", "Processing");

    expect(await call(IPC_CHANNELS.WORKFLOW_STOP, "stop-shave")).toEqual({ success: true });
    finishUpload?.(uploaded);

    expect(await run).toMatchObject({ success: false, errorCode: "workflow.stoppedByUser" });
    expect(testState.updateShaveStatus).toHaveBeenLastCalledWith("stop-shave", "Failed");
    expect(await call(IPC_CHANNELS.WORKFLOW_GET_RETRY_STATUS, "stop-shave")).toMatchObject({
      stages: [{ stage: ProgressStage.CONVERTING_AUDIO }],
    });
  });

  it("says so when there is no run to stop", async () => {
    expect(await call(IPC_CHANNELS.WORKFLOW_STOP, "idle-shave")).toMatchObject({
      success: false,
      errorCode: "workflow.cannotStop",
    });
  });

  it("does not mark a running shave as failed when it is started a second time", async () => {
    testState.uploadVideo.mockReturnValue(new Promise(() => {}));
    void call(IPC_CHANNELS.PROCESS_VIDEO_FILE, "C:\\temp\\a.mp4", "twice-shave");
    const second = await call(IPC_CHANNELS.PROCESS_VIDEO_FILE, "C:\\temp\\a.mp4", "twice-shave");

    expect(second).toMatchObject({ success: false, errorCode: "workflow.alreadyRunning" });
    expect(testState.updateShaveStatus).not.toHaveBeenCalledWith("twice-shave", "Failed");
  });

  it("starts over with the recording when a restart lost the run's data", async () => {
    testState.getShaveVideoFilePath.mockReturnValue("C:\\temp\\kept.mp4");
    testState.uploadVideo.mockRejectedValue(new Error("offline"));

    await call(IPC_CHANNELS.WORKFLOW_RETRY_SHAVE, "restarted-shave");

    expect(testState.uploadVideo).toHaveBeenCalledWith("C:\\temp\\kept.mp4");
  });

  it("says so when nothing is left to retry with", async () => {
    testState.getShaveById.mockReturnValue({ videoEmbedUrl: null });

    expect(await call(IPC_CHANNELS.WORKFLOW_RETRY_SHAVE, "gone-shave")).toMatchObject({
      success: false,
      errorCode: "workflow.cannotRetryShave",
    });
    expect(testState.updateShaveStatus).toHaveBeenLastCalledWith("gone-shave", "Failed");
  });
});
