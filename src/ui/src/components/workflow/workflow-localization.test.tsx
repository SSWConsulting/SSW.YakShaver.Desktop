import {
  ProgressStage,
  WORKFLOW_STAGE_ORDER,
  type WorkflowState,
  type WorkflowStatus,
} from "@shared/types/workflow";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { ShaveStatus } from "../../types";
import { HealthStatus } from "../health-status/health-status";
import { ApprovalDialog } from "./ApprovalDialog";
import { FinalResultPanel } from "./FinalResultPanel";
import { PromptSelectionDialog } from "./PromptSelectionDialog";
import { ShaveOutcomeView } from "./ShaveOutcomeView";
import { StageWithContent } from "./StageWithContent";
import { WorkflowProgressPanel } from "./WorkflowProgressPanel";

type ProgressCallback = (payload: unknown) => void;

const { progressCallbacks, ipc } = vi.hoisted(() => {
  const callbacks = new Set<ProgressCallback>();
  return {
    progressCallbacks: callbacks,
    ipc: {
      workflow: {
        onProgressNeo: vi.fn((callback: ProgressCallback) => {
          callbacks.add(callback);
          return () => callbacks.delete(callback);
        }),
        getState: vi.fn(),
        retryFromStage: vi.fn(),
      },
      mcp: {
        onStepUpdate: vi.fn(() => () => {}),
        processMessage: vi.fn(),
        addToolToWhitelist: vi.fn(),
      },
      shave: { getById: vi.fn(), updateStatus: vi.fn() },
      portal: { cancelWorkItem: vi.fn() },
      pipelines: { rerunTask: vi.fn() },
    },
  };
});

vi.mock("@/services/ipc-client", () => ({ ipcClient: ipc }));

function buildState(
  overrides: Partial<Record<ProgressStage, { status: WorkflowStatus; payload?: unknown }>>,
): WorkflowState {
  const step = (stage: ProgressStage) => ({
    stage,
    status: overrides[stage]?.status ?? "completed",
    payload: overrides[stage]?.payload ? JSON.stringify(overrides[stage].payload) : undefined,
  });
  return {
    uploading_video: step(ProgressStage.UPLOADING_VIDEO),
    downloading_video: step(ProgressStage.DOWNLOADING_VIDEO),
    converting_audio: step(ProgressStage.CONVERTING_AUDIO),
    transcribing: step(ProgressStage.TRANSCRIBING),
    optimizing_transcript: step(ProgressStage.OPTIMIZING_TRANSCRIPT),
    analyzing_transcript: step(ProgressStage.ANALYZING_TRANSCRIPT),
    selecting_prompt: step(ProgressStage.SELECTING_PROMPT),
    executing_task: step(ProgressStage.EXECUTING_TASK),
    updating_metadata: step(ProgressStage.UPDATING_METADATA),
  };
}

function emit(state: WorkflowState) {
  act(() => {
    for (const callback of progressCallbacks) callback({ shaveId: "shave-1", state });
  });
}

function executingTask(finalOutput: unknown) {
  return {
    status: "completed" as const,
    payload: {
      finalOutput: JSON.stringify(finalOutput),
      steps: [{ type: "tool_call", toolName: "GitHub__issue_write" }],
    },
  };
}

beforeEach(async () => {
  await i18n.changeLanguage("zh-CN");
});

afterEach(async () => {
  await act(() => i18n.changeLanguage("en"));
  vi.clearAllMocks();
});

describe("workflow page in Chinese", () => {
  it("names every stage", () => {
    render(<WorkflowProgressPanel mode="hydrated" hydratedState={buildState({})} />);

    expect(screen.getByText("AI 工作流进度")).toBeInTheDocument();
    const names = [
      "上传视频",
      "下载视频",
      "转换音频",
      "转录",
      "优化转录文本",
      "分析转录文本",
      "选择提示词",
      "执行任务",
      "更新元数据",
    ];
    expect(names).toHaveLength(WORKFLOW_STAGE_ORDER.length);
    for (const name of names) expect(screen.getByText(name)).toBeInTheDocument();
  });

  it("says which stage the user stopped", () => {
    const state = buildState({
      [ProgressStage.SELECTING_PROMPT]: { status: "failed", payload: { cancelled: true } },
    });
    render(<WorkflowProgressPanel mode="hydrated" shaveId="shave-1" hydratedState={state} />);

    expect(
      screen.getByText(
        "你在“选择提示词”阶段停止了本次运行。可以重试该步骤，从那里继续；也可以清除本次运行，重新开始。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试选择提示词" })).toBeInTheDocument();
  });

  it("translates known result fields and leaves unknown fields and values alone", () => {
    render(<FinalResultPanel />);
    emit(
      buildState({
        [ProgressStage.EXECUTING_TASK]: executingTask({
          Status: "success",
          Title: "Fix login bug",
          StoryPoints: 3,
        }),
      }),
    );

    expect(screen.getByText("最终结果")).toBeInTheDocument();
    expect(screen.getByText("成功")).toBeInTheDocument();
    expect(screen.getByText("标题")).toBeInTheDocument();
    expect(screen.getByText("Fix login bug")).toBeInTheDocument();
    expect(screen.getByText("Story Points")).toBeInTheDocument();
  });

  it("switches the warning for a failed upload when the language changes", async () => {
    render(<FinalResultPanel />);
    emit(
      buildState({
        [ProgressStage.UPLOADING_VIDEO]: { status: "failed" },
        [ProgressStage.EXECUTING_TASK]: executingTask({ Status: "success", Title: "A" }),
      }),
    );
    expect(screen.getByText("工作项已创建，但视频上传到 YouTube 失败。")).toBeInTheDocument();

    await act(() => i18n.changeLanguage("en"));
    expect(
      screen.getByText("The work item was created, but uploading the video to YouTube failed."),
    ).toBeInTheDocument();
  });

  it("keeps the undo prompt for the AI in English", async () => {
    ipc.mcp.processMessage.mockResolvedValue({ success: true });
    ipc.shave.getById.mockResolvedValue({ success: true, data: {} });
    render(<FinalResultPanel />);
    emit(
      buildState({
        [ProgressStage.EXECUTING_TASK]: executingTask({ Status: "success", Title: "A" }),
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "撤销" }));

    const prompt = ipc.mcp.processMessage.mock.calls[0][0];
    expect(prompt).toContain("I now need you to undo the effects of that run.");
    expect(prompt).not.toMatch(/\p{Script=Han}/u);
  });

  it("shows a stored shave's status in Chinese", async () => {
    ipc.shave.getById.mockResolvedValue({
      success: true,
      data: { id: "s1", title: "My shave", shaveStatus: ShaveStatus.Failed, errorCode: "E1" },
    });
    ipc.workflow.getState.mockResolvedValue({ success: false, reason: "not_found" });
    render(<ShaveOutcomeView shaveId="s1" />);

    expect(await screen.findByText("失败")).toBeInTheDocument();
    expect(screen.getByText("错误代码：E1")).toBeInTheDocument();
  });
});

describe("task execution errors", () => {
  const failedStep = { type: "tool_result", error: "boom" };

  it.each([
    ["en", 1, "1 error occurred during task execution"],
    ["en", 2, "2 errors occurred during task execution"],
    ["zh-CN", 2, "执行任务时发生 2 个错误"],
  ])("counts them in %s (%i)", async (language, count, text) => {
    await i18n.changeLanguage(language);
    render(
      <StageWithContent
        stage="executing_task"
        payload={{ steps: Array.from({ length: count }, () => failedStep) }}
      />,
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe("tool arguments", () => {
  it("stay visible when the language changes", async () => {
    render(
      <StageWithContent
        stage="executing_task"
        payload={{
          steps: [{ type: "tool_call", toolName: "GitHub__issue_write", args: { title: "A bug" } }],
        }}
      />,
    );
    await userEvent.click(screen.getByText("参数"));
    expect(await screen.findByText(/"title": "A bug"/)).toBeInTheDocument();

    await act(() => i18n.changeLanguage("en"));
    expect(screen.getByText("Arguments")).toBeInTheDocument();
    expect(screen.getByText(/"title": "A bug"/)).toBeInTheDocument();
  });
});

describe("dialogs in Chinese", () => {
  it("asks to approve a tool", async () => {
    render(
      <ApprovalDialog
        request={{
          requestId: "r1",
          type: "tool_approval",
          payload: { toolName: "GitHub__issue_write", args: {} },
        }}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getByText("是否允许 YakShaver 使用“Issue Write”？")).toBeInTheDocument();
    for (const name of ["停止", "审阅", "始终允许", "允许"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole("button", { name: "更多信息……" }));
    expect(screen.getByText("允许", { selector: "span" }).parentElement).toHaveTextContent(
      "允许：仅本次使用。",
    );
  });

  it("shows a failure that is already in Chinese as it is", async () => {
    ipc.mcp.addToolToWhitelist.mockResolvedValue({ success: false });
    render(
      <ApprovalDialog
        request={{
          requestId: "r1",
          type: "tool_approval",
          payload: { toolName: "GitHub__issue_write", args: {} },
        }}
        onSubmit={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "始终允许" }));

    expect(await screen.findByText("无法将工具加入白名单。")).toBeInTheDocument();
  });

  it("asks to confirm the project", () => {
    const project = { id: "p1", name: "Website", source: "local" as const, reason: "Best match" };
    render(
      <PromptSelectionDialog
        request={{
          requestId: "r1",
          type: "project_selection",
          payload: { selectedProject: project, allProjects: [project] },
        }}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getByText("要继续使用这个项目吗？")).toBeInTheDocument();
    expect(screen.getByText("本地")).toBeInTheDocument();
    expect(screen.getByText("Best match")).toBeInTheDocument();
  });

  it("describes an unhealthy server", () => {
    render(<HealthStatus isDisabled={false} isChecking={false} isHealthy={false} error="401" />);

    expect(screen.getByLabelText("异常：401")).toBeInTheDocument();
  });
});

describe("backend messages", () => {
  const stoppedByUser = {
    error:
      "You stopped this run. If it was already creating a work item, check your backlog before you run it again.",
    errorCode: "workflow.stoppedByUser",
  };

  async function expandFailedStage(payload: unknown) {
    render(
      <WorkflowProgressPanel
        mode="hydrated"
        hydratedState={buildState({ [ProgressStage.TRANSCRIBING]: { status: "failed", payload } })}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /^转录/ }));
  }

  it("translates a stage failure, and follows a language change", async () => {
    await expandFailedStage(stoppedByUser);
    expect(
      screen.getByText("你停止了本次运行。如果当时已经在创建工作项，请先检查待办列表再重新运行。"),
    ).toBeInTheDocument();

    await act(() => i18n.changeLanguage("en"));
    expect(screen.getByText(stoppedByUser.error)).toBeInTheDocument();
  });

  it("adds a Chinese summary to a stage failure without a code", async () => {
    await expandFailedStage({ error: "socket hang up" });
    expect(screen.getByText("操作失败：socket hang up")).toBeInTheDocument();
  });

  it("translates the steps the app itself reports", () => {
    render(
      <StageWithContent
        stage="executing_task"
        payload={{
          steps: [
            {
              type: "start",
              message: "Orchestrating with Claude Code…",
              messageCode: "step.claudeStarted",
            },
            {
              type: "tool_denied",
              message: "User feedback: use the other repo",
              messageCode: "step.feedback",
              messageParams: { feedback: "use the other repo" },
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("正在使用 Claude Code 编排……")).toBeInTheDocument();
    expect(screen.getByText("用户反馈：use the other repo")).toBeInTheDocument();
  });

  it("translates the failed upload in the final result", () => {
    render(<FinalResultPanel />);
    emit(
      buildState({
        [ProgressStage.UPLOADING_VIDEO]: {
          status: "failed",
          payload: { error: "Not authenticated", errorCode: "youtube.notSignedIn" },
        },
        [ProgressStage.EXECUTING_TASK]: executingTask({ Status: "success", Title: "A" }),
      }),
    );
    expect(screen.getByText("尚未登录 YouTube")).toBeInTheDocument();
  });
});
