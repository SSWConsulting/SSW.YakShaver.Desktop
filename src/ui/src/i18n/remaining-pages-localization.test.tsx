import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YouTubeConnection } from "@/components/auth/YouTubeConnection";
import { Cloud360ProjectDialog } from "@/components/cloud360/Cloud360ProjectDialog";
import { deriveStatusDashboard } from "@/components/layout/status-dashboard";
import { OnboardingSidebar } from "@/components/onboarding/OnboardingSidebar";
import { VideoPreviewModal } from "@/components/recording/VideoPreviewModal";
import { YouTubeAuthProvider } from "@/contexts/YouTubeAuthContext";
import { timeAgo } from "@/lib/utils";
import { HomePage } from "@/pages/HomePage";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { AuthStatus, ShaveStatus } from "@/types";
import { i18n } from "./index";

const { ipc } = vi.hoisted(() => ({
  ipc: {
    shave: { getAll: vi.fn() },
    workflow: { onProgressNeo: vi.fn(() => () => {}) },
    mcp: { listServers: vi.fn(), checkServerHealthAsync: vi.fn() },
    portal: { getMyProjects: vi.fn() },
    youtube: { getAuthStatus: vi.fn() },
    cloud360: { checkCredits: vi.fn(), listProjects: vi.fn() },
  },
}));

// The provider SDKs are root dependencies, which the UI test job in CI does not install.
vi.mock("@shared/llm/llm-providers", () => ({ LLM_PROVIDER_CONFIGS: {} }));
vi.mock("@/services/ipc-client", () => ({ ipcClient: ipc }));

const SHAVE = {
  id: "1",
  title: "Untitled",
  projectName: "Website",
  shaveStatus: ShaveStatus.Failed,
  workItemUrl: null,
  videoEmbedUrl: null,
  createdAt: new Date().toISOString(),
  updatedAt: null,
};

function renderHomePage() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );
}

describe("home, recording and onboarding in Chinese", () => {
  beforeEach(async () => {
    ipc.shave.getAll.mockResolvedValue({ success: true, data: [SHAVE] });
    ipc.mcp.listServers.mockResolvedValue([]);
    vi.stubGlobal("electronAPI", {
      screenRecording: {
        hasAudio: vi.fn().mockResolvedValue({ success: true, hasAudio: false }),
        cleanupTempFile: vi.fn(),
      },
    });
    URL.createObjectURL = vi.fn(() => "blob:video");
    URL.revokeObjectURL = vi.fn();
    await i18n.changeLanguage("zh-CN");
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await act(() => i18n.changeLanguage("en"));
  });

  it("translates the shave list and follows a language change", async () => {
    renderHomePage();

    expect(await screen.findByText("我的 Shave")).toBeInTheDocument();
    expect(screen.getByText("更新时间")).toBeInTheDocument();
    expect(screen.getByText("未命名")).toBeInTheDocument();
    expect(screen.getByText("失败")).toBeInTheDocument();
    expect(screen.getByText("刚刚")).toBeInTheDocument();

    await act(() => i18n.changeLanguage("en"));

    expect(screen.getByText("Updated")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("just now")).toBeInTheDocument();
  });

  it("finds an untitled shave by the title shown on screen", async () => {
    ipc.shave.getAll.mockResolvedValue({
      success: true,
      data: [SHAVE, { ...SHAVE, id: "2", title: "Fix login" }],
    });
    renderHomePage();
    expect(await screen.findByText("Fix login")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "未命名" } });

    expect(screen.getByText("未命名")).toBeInTheDocument();
    expect(screen.queryByText("Fix login")).not.toBeInTheDocument();

    await act(() => i18n.changeLanguage("en"));
    expect(screen.getByText("No shaves match your filters.")).toBeInTheDocument();
  });

  it("translates the empty shave list", async () => {
    ipc.shave.getAll.mockResolvedValue({ success: true, data: [] });
    renderHomePage();
    expect(await screen.findByText("录制屏幕并描述问题")).toBeInTheDocument();
  });

  it("uses Chinese dates for older shaves", () => {
    expect(timeAgo(new Date("2020-03-05T12:00:00"))).toBe("2020/3/5");
  });

  it("translates the projects page around the original error", async () => {
    ipc.portal.getMyProjects.mockResolvedValue({ success: false, error: "HTTP 500" });
    render(<ProjectsPage />);
    expect(await screen.findByText("无法加载你的项目。")).toBeInTheDocument();
    expect(screen.getByText("HTTP 500")).toBeInTheDocument();
  });

  it("translates the sidebar status", () => {
    const status = deriveStatusDashboard({
      isAuthenticated: false,
      mcpServers: [],
      mcpHealthById: {},
      llmConfig: null,
      videoHostStatus: AuthStatus.AUTHENTICATED,
    });
    expect(status.videoHost.message).toBe("已连接：YouTube。");
    expect(status.login.message).toBe("你的 Shave 不会同步到门户。");
  });

  it("translates the recording preview", async () => {
    render(
      <MemoryRouter>
        <VideoPreviewModal
          open
          videoBlob={new Blob()}
          videoFilePath="video.mp4"
          approvalMode="ask"
          onClose={vi.fn()}
          onRetry={vi.fn()}
          onContinue={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/未在录制内容中检测到声音/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新录制" })).toBeInTheDocument();
  });

  it("translates the reason a tenant can't record", async () => {
    ipc.cloud360.checkCredits.mockResolvedValue({ canShave: false, reason: "no-subscription" });
    ipc.cloud360.listProjects.mockResolvedValue([]);
    render(<Cloud360ProjectDialog open onOpenChange={vi.fn()} onConfirm={vi.fn()} />);
    expect(await screen.findByText("没有有效的订阅")).toBeInTheDocument();
  });

  it("translates the onboarding steps", () => {
    render(
      <OnboardingSidebar
        connectorPositions={[]}
        stepListRef={{ current: null }}
        stepIconRefs={{ current: [] }}
        getSidebarStepStatus={() => "pending"}
      />,
    );
    expect(screen.getByText("连接 MCP 服务器")).toBeInTheDocument();
  });

  it("translates a YouTube sign-in error by its code", async () => {
    ipc.youtube.getAuthStatus.mockResolvedValue({
      status: AuthStatus.ERROR,
      error: "Authentication timed out",
      errorCode: "auth.timedOut",
    });
    render(
      <YouTubeAuthProvider>
        <YouTubeConnection />
      </YouTubeAuthProvider>,
    );
    expect(await screen.findByText(i18n.t("backend:auth.timedOut"))).toBeInTheDocument();
    expect(screen.queryByText("Authentication timed out")).not.toBeInTheDocument();
  });
});
