import { PRESET_SERVER_IDS } from "@shared/mcp/preset-servers";
import { WORKFLOW_STAGE_ORDER } from "@shared/types/workflow";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StatusDashboard } from "./StatusDashboard";
import { STATUS_DASHBOARD_REFRESH_EVENT } from "./status-dashboard";

// vi.hoisted so the mock factory (hoisted above the imports) can reference these.
const { status, listServers, checkServerHealthAsync, getConfig, checkOrchestratorReadiness } =
  vi.hoisted(() => ({
    status: vi.fn(),
    listServers: vi.fn(),
    checkServerHealthAsync: vi.fn(),
    getConfig: vi.fn(),
    checkOrchestratorReadiness: vi.fn(),
  }));

vi.mock("@/services/ipc-client", () => ({
  ipcClient: {
    auth: { identityServer: { status } },
    mcp: { listServers, checkServerHealthAsync },
    llm: { getConfig, checkOrchestratorReadiness },
    workflow: { onProgressNeo },
  },
}));

/** Sends a workflow progress event, as the backend does after every stage change. */
let sendProgress: (progress: unknown) => void = () => undefined;
const { onProgressNeo } = vi.hoisted(() => ({ onProgressNeo: vi.fn() }));

// The video-host row reads the same YouTube auth context the Record button gates on;
// mocked here so tests can drive it without standing up YouTubeAuthProvider (which
// would pull in its own IPC + workflow-event subscriptions).
const { useYouTubeAuth } = vi.hoisted(() => ({ useYouTubeAuth: vi.fn() }));
vi.mock("@/contexts/YouTubeAuthContext", () => ({ useYouTubeAuth }));

function mockVideoHost(status: string, isLoading = false) {
  useYouTubeAuth.mockReturnValue({ authState: { status }, isLoading });
}

const GITHUB = { id: PRESET_SERVER_IDS.GITHUB, name: "GitHub", builtin: false, enabled: true };
const healthyLlm = {
  languageModel: { provider: "openai", model: "gpt-5.2", apiKey: "test-api-key" },
};

describe("StatusDashboard (#948)", () => {
  beforeEach(() => {
    status.mockReset();
    listServers.mockReset();
    checkServerHealthAsync.mockReset();
    getConfig.mockReset();
    checkOrchestratorReadiness.mockReset();
    useYouTubeAuth.mockReset();
    onProgressNeo.mockReset();
    onProgressNeo.mockImplementation((callback: typeof sendProgress) => {
      sendProgress = callback;
      return () => undefined;
    });
    mockVideoHost("authenticated");
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows a yellow login warning, red video-host, MCP and language-model rows with the exact warning copy when nothing is configured", async () => {
    status.mockResolvedValue({ status: "not_authenticated" });
    listServers.mockResolvedValue([]);
    getConfig.mockResolvedValue(null);
    mockVideoHost("not_authenticated");

    render(<StatusDashboard />);

    await waitFor(() => expect(listServers).toHaveBeenCalled());

    expect(
      screen.getByText(
        "You don't have any MCP server connected, so the shave or request might fail",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "You don't have any language model connected, so probably the shave will fail",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/not be synced with the portal/i)).toBeTruthy();
    expect(
      screen.getByText("You don't have any video host connected, so you can't start recording"),
    ).toBeTruthy();
  });

  it("shows no warning text for a row once its config is healthy", async () => {
    status.mockResolvedValue({ status: "authenticated" });
    listServers.mockResolvedValue([GITHUB]);
    checkServerHealthAsync.mockResolvedValue({ isHealthy: true, isChecking: false });
    getConfig.mockResolvedValue(healthyLlm);

    render(<StatusDashboard />);

    await waitFor(() => expect(checkServerHealthAsync).toHaveBeenCalled());
    expect(screen.queryByText(/might fail/i)).toBeNull();
    expect(screen.queryByText(/probably the shave will fail/i)).toBeNull();
    expect(screen.queryByText(/not be synced with the portal/i)).toBeNull();
    expect(screen.queryByText(/can't start recording/i)).toBeNull();
  });

  it("re-checks on STATUS_DASHBOARD_REFRESH_EVENT (e.g. after Settings closes)", async () => {
    status.mockResolvedValue({ status: "not_authenticated" });
    listServers.mockResolvedValue([]);
    getConfig.mockResolvedValue(null);

    render(<StatusDashboard />);
    await waitFor(() => expect(listServers).toHaveBeenCalledTimes(1));

    status.mockResolvedValue({ status: "authenticated" });
    await act(async () => {
      window.dispatchEvent(new Event(STATUS_DASHBOARD_REFRESH_EVENT));
    });

    await waitFor(() => expect(listServers).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/not be synced with the portal/i)).toBeNull());
  });

  describe("keeping the MCP row in step with the connection", () => {
    const NO_MCP = /don't have any MCP server connected/i;
    const failedState = Object.fromEntries(
      WORKFLOW_STAGE_ORDER.map((stage) => [
        stage,
        { stage, status: stage === "executing_task" ? "failed" : "completed" },
      ]),
    );
    const flush = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

    beforeEach(async () => {
      vi.useFakeTimers();
      status.mockResolvedValue({ status: "authenticated" });
      listServers.mockResolvedValue([GITHUB]);
      getConfig.mockResolvedValue(healthyLlm);
      checkServerHealthAsync.mockResolvedValue({ isHealthy: true, isChecking: false });
      render(<StatusDashboard />);
      await flush();
      return () => vi.useRealTimers();
    });

    it("turns red when a stage fails while the server cannot be reached, then recovers", async () => {
      expect(screen.queryByText(NO_MCP)).toBeNull();

      checkServerHealthAsync.mockResolvedValue({ isHealthy: false, isChecking: false });
      sendProgress({ shaveId: "s1", state: failedState });
      await flush();
      expect(screen.getByText(NO_MCP)).toBeTruthy();

      checkServerHealthAsync.mockResolvedValue({ isHealthy: true, isChecking: false });
      await flush(30_000);
      expect(screen.queryByText(NO_MCP)).toBeNull();
    });

    it("checks once per failure, not on every later progress event", async () => {
      sendProgress({ shaveId: "s1", state: failedState });
      await flush();
      sendProgress({ shaveId: "s1", state: failedState });
      await flush();

      expect(checkServerHealthAsync).toHaveBeenCalledTimes(2);
    });

    it("stops checking after a while, and at once when the user has to sign in", async () => {
      checkServerHealthAsync.mockResolvedValue({ isHealthy: false, isChecking: false });
      sendProgress({ shaveId: "s1", state: failedState });
      await flush();
      for (let i = 0; i < 20; i++) await flush(30_000);
      const callsWhenLost = checkServerHealthAsync.mock.calls.length;
      // On start, after the failure, and then ten times.
      expect(callsWhenLost).toBe(12);

      checkServerHealthAsync.mockResolvedValue({ isHealthy: true, isChecking: false });
      await act(async () => void window.dispatchEvent(new Event("focus")));
      checkServerHealthAsync.mockResolvedValue({
        isHealthy: false,
        isChecking: false,
        authFailed: true,
      });
      await act(async () => void window.dispatchEvent(new Event("focus")));
      const callsWhenSignedOut = checkServerHealthAsync.mock.calls.length;
      for (let i = 0; i < 20; i++) await flush(30_000);
      expect(checkServerHealthAsync).toHaveBeenCalledTimes(callsWhenSignedOut);
    });

    it("checks again when the computer goes offline", async () => {
      checkServerHealthAsync.mockResolvedValue({ isHealthy: false, isChecking: false });
      await act(async () => void window.dispatchEvent(new Event("offline")));
      await flush();

      expect(screen.getByText(NO_MCP)).toBeTruthy();
    });
  });

  it("shows a red language-model row when the local-claude backend is configured but not ready", async () => {
    status.mockResolvedValue({ status: "authenticated" });
    listServers.mockResolvedValue([]);
    getConfig.mockResolvedValue({
      languageModel: { provider: "openai", model: "gpt-5.2", apiKey: "test-api-key" },
      orchestrationBackend: "local-claude",
    });
    checkOrchestratorReadiness.mockResolvedValue({
      installed: false,
      authenticated: false,
      ready: false,
      state: "not-installed",
      message: "Claude Code CLI not found.",
    });

    render(<StatusDashboard />);

    await waitFor(() => expect(checkOrchestratorReadiness).toHaveBeenCalled());
    expect(screen.getByText(/claude code cli not found/i)).toBeTruthy();
  });

  it("re-derives the video-host row from context alone, with no extra IPC round-trip", async () => {
    status.mockResolvedValue({ status: "authenticated" });
    listServers.mockResolvedValue([]);
    getConfig.mockResolvedValue(healthyLlm);
    mockVideoHost("not_authenticated");

    const { rerender } = render(<StatusDashboard />);
    await waitFor(() => expect(screen.getByText(/you can't start recording/i)).toBeTruthy());
    const ipcCallsSoFar = listServers.mock.calls.length;

    // Connecting YouTube in Settings updates the context; the row must follow immediately
    // rather than waiting for the next focus/refresh re-check.
    mockVideoHost("authenticated");
    rerender(<StatusDashboard />);

    await waitFor(() => expect(screen.queryByText(/you can't start recording/i)).toBeNull());
    expect(listServers).toHaveBeenCalledTimes(ipcCallsSoFar);
  });

  it("address review #949: exposes the status row container as an aria-live region", async () => {
    status.mockResolvedValue({ status: "authenticated" });
    listServers.mockResolvedValue([]);
    getConfig.mockResolvedValue(healthyLlm);

    render(<StatusDashboard />);

    await waitFor(() => expect(listServers).toHaveBeenCalled());

    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
  });
});
