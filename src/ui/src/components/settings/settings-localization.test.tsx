import { PRESET_SERVER_IDS } from "@shared/mcp/preset-servers";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { CustomPromptSettingsPanel } from "./custom-prompt/CustomPromptManager";
import { promptFormSchema } from "./custom-prompt/schema";
import { ToolApprovalSetting } from "./general/ToolApprovalSetting";
import { OrchestratorBackendSetting } from "./llm/OrchestratorBackendSetting";
import { McpJiraCard } from "./mcp/jira/mcp-jira-card";
import { McpServerImportPreview } from "./mcp/McpServerImportPreview";
import { mcpServerSchema, parseMcpServersJson } from "./mcp/mcp-server-config";
import { ReleaseChannelSetting } from "./release-channels/ReleaseChannelSetting";
import { SettingsDialog } from "./SettingsDialog";
import { useSettingsTabHealth } from "./settings-health";

const { userSettings, llm, mcp, settings, releaseChannel } = vi.hoisted(() => ({
  userSettings: {
    get: vi.fn(),
    update: vi.fn(),
    getLanguage: vi.fn(),
    onLanguageUpdate: vi.fn(() => () => {}),
  },
  llm: { getConfig: vi.fn(), checkOrchestratorReadiness: vi.fn() },
  mcp: { listServers: vi.fn(), checkServerHealthAsync: vi.fn() },
  settings: { getAllPrompts: vi.fn(), getTemplates: vi.fn() },
  releaseChannel: { get: vi.fn(), listReleases: vi.fn(), getCurrentVersion: vi.fn() },
}));

// The provider SDKs are root dependencies, which the UI test job in CI does not install.
vi.mock("@shared/llm/llm-providers", () => ({ LLM_PROVIDER_CONFIGS: {} }));
vi.mock("@/services/ipc-client", () => ({
  ipcClient: { userSettings, llm, mcp, settings, releaseChannel },
}));

const GITHUB = { id: PRESET_SERVER_IDS.GITHUB, name: "GitHub", enabled: true };

function HealthHarness() {
  const health = useSettingsTabHealth(true);
  return <p>{health.mcp?.message}</p>;
}

describe("settings in Chinese", () => {
  beforeEach(async () => {
    userSettings.get.mockResolvedValue({
      toolApprovalMode: "ask",
      closeBehavior: "quit",
      language: "zh-CN",
      hotkeys: { startRecording: "F12" },
      openAtLogin: false,
      executingTaskTimeoutMs: 60_000,
    });
    userSettings.getLanguage.mockResolvedValue({ language: "zh-CN", isSelectable: true });
    llm.getConfig.mockResolvedValue(null);
    mcp.listServers.mockResolvedValue([GITHUB]);
    mcp.checkServerHealthAsync.mockResolvedValue({ isHealthy: false });
    settings.getAllPrompts.mockResolvedValue([]);
    settings.getTemplates.mockResolvedValue([
      {
        id: "default",
        name: "Create Issues Template",
        description: "Template for creating issues from video recordings",
        content: "Project Name: x",
        isTemplate: true,
      },
    ]);
    releaseChannel.get.mockResolvedValue({ type: "latest" });
    releaseChannel.getCurrentVersion.mockResolvedValue({ version: "1.0.0" });
    await i18n.changeLanguage("zh-CN");
  });

  afterEach(async () => {
    await act(() => i18n.changeLanguage("en"));
  });

  it("translates the dialog, its tabs and the general panel", async () => {
    render(<SettingsDialog />);
    await userEvent.click(screen.getByRole("button", { name: "打开设置" }));

    expect(await screen.findByRole("tab", { name: /模型设置/ })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "设置 — 通用" })).toBeInTheDocument();
    expect(screen.getByText("关闭窗口时")).toBeInTheDocument();
  });

  it("names the approval mode in Chinese", async () => {
    render(<ToolApprovalSetting isActive />);
    expect(await screen.findByText("询问")).toBeInTheDocument();
  });

  it("updates a health warning already on screen when the language changes", async () => {
    render(<HealthHarness />);
    expect(await screen.findByText(/^GitHub 已断开连接/)).toBeInTheDocument();

    await act(() => i18n.changeLanguage("en"));
    expect(screen.getByText(/^GitHub is disconnected\./)).toBeInTheDocument();
  });

  it("translates the built-in prompt template's name and description", async () => {
    render(<CustomPromptSettingsPanel isActive />);
    expect(await screen.findByText("创建 Issue 模板")).toBeInTheDocument();
    expect(screen.queryByText("Create Issues Template")).not.toBeInTheDocument();
  });

  it("formats release dates for Chinese", async () => {
    const publishedAt = "2026-03-04T05:06:07Z";
    releaseChannel.listReleases.mockResolvedValue({
      status: "success",
      releases: [{ prNumber: "12", tag: "t", version: "1.0.0-beta.12.1", publishedAt }],
    });
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.scrollIntoView ??= () => {};
    render(<ReleaseChannelSetting isActive />);
    await screen.findByText("1.0.0");
    screen.getByRole("combobox").focus();
    await userEvent.keyboard("{Enter}");

    const expected = new Date(publishedAt).toLocaleString("zh-CN");
    expect(await screen.findByText(expected)).toBeInTheDocument();
  });

  it("translates what the backend says about releases and Claude Code", async () => {
    releaseChannel.listReleases.mockResolvedValue({
      status: "warning",
      releases: [],
      warning: "GitHub API rate limit reached.",
      messageCode: "releases.rateLimitedCached",
    });
    llm.getConfig.mockResolvedValue({ orchestrationBackend: "local-claude" });
    llm.checkOrchestratorReadiness.mockResolvedValue({
      ready: false,
      message: "Claude Code CLI not found on PATH.",
      messageCode: "claude.notInstalled",
    });
    render(
      <>
        <Toaster />
        <ReleaseChannelSetting isActive />
        <OrchestratorBackendSetting isActive />
      </>,
    );

    expect(await screen.findByText(/^已达到 GitHub API 速率限制/)).toBeInTheDocument();
    expect(await screen.findByText(/^在 PATH 中找不到 Claude Code CLI/)).toBeInTheDocument();
  });

  it("counts servers in the import preview", () => {
    render(
      <McpServerImportPreview
        configs={[{ id: "", name: "One", transport: "stdio", command: "npx" }]}
      />,
    );
    expect(screen.getByText("导入预览（1 个服务器）")).toBeInTheDocument();
  });
});

describe("text with embedded elements", () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage("en"));
  });

  it.each([
    [
      "en",
      "Set up",
      "Trust YakShaver in your Atlassian admin . Go to Apps › AI Settings › Rovo MCP server › Your domains and add:",
      "Atlassian admin",
    ],
    [
      "zh-CN",
      "设置",
      "在 Atlassian 管理后台 中信任 YakShaver。前往 Apps › AI Settings › Rovo MCP server › Your domains，然后添加：",
      "Atlassian 管理后台",
    ],
  ])("keeps the Jira setup link in %s", async (language, button, instructions, linkName) => {
    await i18n.changeLanguage(language);
    render(<McpJiraCard viewMode="detailed" />);
    await userEvent.click(screen.getByRole("button", { name: button }));

    const link = screen.getByRole("link", { name: linkName });
    expect(link).toHaveAttribute("href", "https://admin.atlassian.com");
    expect(link.querySelector("svg")).not.toBeNull();
    expect(link.parentElement).toHaveTextContent(instructions, { normalizeWhitespace: true });
  });

  it("shows the orchestrator's command name as code", async () => {
    llm.getConfig.mockResolvedValue(null);
    render(<OrchestratorBackendSetting isActive />);

    const command = await screen.findByText("claude", { selector: "code" });
    expect(command.parentElement).toHaveTextContent(
      "Claude Code requires the claude CLI installed, and uses",
    );
  });
});

describe("validation messages", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("follow the language in use when the form is validated", async () => {
    await i18n.changeLanguage("zh-CN");

    expect(promptFormSchema.safeParse({ name: "", content: "x" }).error?.issues[0]?.message).toBe(
      "请输入提示词名称",
    );
    expect(
      mcpServerSchema.safeParse({ name: "", transport: "stdio", command: "npx" }).error?.issues[0]
        ?.message,
    ).toBe("请输入名称");
  });

  it.each([
    ["en", "", "Name is required"],
    ["en", "a b", "Server 'a b': Name: Only letters"],
    ["zh-CN", "", "请输入名称"],
    ["zh-CN", "a b", "服务器“a b”：Name："],
  ])("names the invalid JSON field once in %s for name '%s'", async (language, name, expected) => {
    await i18n.changeLanguage(language);

    const result = parseMcpServersJson(
      JSON.stringify({ name, transport: "stdio", command: "npx" }),
    );

    expect(result.success).toBe(false);
    expect(!result.success && result.message.startsWith(expected)).toBe(true);
  });

  it("doesn't repeat the field for a blank command in Chinese", async () => {
    await i18n.changeLanguage("zh-CN");

    const result = parseMcpServersJson(
      JSON.stringify({ name: "a", transport: "stdio", command: "  " }),
    );

    expect(result).toEqual({
      success: false,
      message: "服务器“a”：使用 stdio 传输方式时必须填写命令",
    });
  });

  it("uses zod's Chinese text for type errors", async () => {
    await i18n.changeLanguage("zh-CN");

    const result = parseMcpServersJson(
      JSON.stringify({ name: "a", transport: "stdio", command: "npx", args: "x" }),
    );

    expect(!result.success && result.message).toMatch(/^服务器“a”：Args：无效输入/);
  });
});
