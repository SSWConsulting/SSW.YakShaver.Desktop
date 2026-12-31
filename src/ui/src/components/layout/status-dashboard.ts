import type { LLMConfigV2, OrchestratorReadiness } from "@shared/types/llm";
import type { MCPServerConfig } from "@shared/types/mcp";
import { WORKFLOW_STAGE_ORDER } from "@shared/types/workflow";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  fetchBacklogProviderHealth,
  isBacklogProvider,
  MCP_HEALTH_REFRESH_EVENT,
} from "@/components/home/mcp-status";
import { fetchOrchestratorReadiness } from "@/components/settings/settings-health";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { AuthStatus, type HealthStatusInfo } from "@/types";
import { parseWorkflowProgressNeoPayload } from "@/utils";

/**
 * #948 — a sidebar status dashboard (between "Projects" and "Settings") that
 * surfaces the things that silently cause a shave to fail: the user isn't logged
 * in, no video host is connected, no MCP server is connected, or no language
 * model is configured. Today none of this is visible until a shave fails, so this
 * dashboard gives an always-on, at-a-glance signal instead.
 *
 * The video-host row exists because a missing video host is the one failure the
 * user hits *before* a shave even starts: ScreenRecorder disables Record until a
 * video host is connected, and the sidebar renders it with `showButtonOnly`, which
 * omits ScreenRecorder's own "Please connect a video platform below" hint — so the
 * button just greys out with no explanation anywhere on screen.
 *
 * `deriveStatusDashboard` is a pure function (unit-testable without IPC);
 * `useStatusDashboard` wires it to the live `ipcClient` reads and keeps it fresh.
 */

/** Window event the dashboard listens for to re-check status (dispatched when the
 * Settings dialog closes, mirroring MCP_HEALTH_REFRESH_EVENT / SETTINGS_HEALTH_REFRESH_EVENT). */
export const STATUS_DASHBOARD_REFRESH_EVENT = "yakshaver:status-dashboard-refresh";

/** How often, and for how long, a lost MCP connection is checked again. */
const RECOVERY_CHECK_INTERVAL_MS = 30_000;
const MAX_RECOVERY_CHECKS = 10;

export type StatusLevel = "green" | "yellow" | "red";

export interface StatusItem {
  level: StatusLevel;
  message: string;
}

export interface StatusDashboard {
  login: StatusItem;
  videoHost: StatusItem;
  mcp: StatusItem;
  languageModel: StatusItem;
}

export interface StatusDashboardInputs {
  /** Whether the user is signed in (`ipcClient.auth.identityServer.status()`). */
  isAuthenticated: boolean;
  /**
   * The raw auth status, when known — lets the login row distinguish a brief
   * in-progress sign-in (AUTHENTICATING) from a settled NOT_AUTHENTICATED/ERROR, so
   * it doesn't show the "not synced" warning while a sign-in is actively underway.
   * Optional/omitted falls back to the same two-state (`isAuthenticated`) behaviour.
   */
  authStatus?: AuthStatus;
  /**
   * The video-host (YouTube) connection status, read from `YouTubeAuthContext` — the exact
   * same state ScreenRecorder gates the Record button on, so the row and the button can
   * never disagree. Ignored in YakShaver Anywhere (cloud-360) mode, where the "video host"
   * is Identity Server sign-in instead. Optional/omitted counts as not connected.
   */
  videoHostStatus?: AuthStatus;
  /**
   * True while that connection check is still in flight (`YouTubeAuthContext.isLoading`).
   * The context reports NOT_AUTHENTICATED until its first check resolves, so without this a
   * connected user would see the red "no video host" warning flash on every app launch —
   * the mirror image of the "never flash a false green" rule the other rows follow.
   */
  isVideoHostLoading?: boolean;
  /** Configured MCP servers (`ipcClient.mcp.listServers()`). */
  mcpServers: ReadonlyArray<Pick<MCPServerConfig, "id" | "name" | "enabled">>;
  /** Health by server id; only an explicit `isHealthy === true` counts as connected
   * (an undefined/still-loading entry is NOT treated as connected, avoiding a false
   * green flash while checks are in flight). */
  mcpHealthById: Readonly<
    Record<string, Pick<HealthStatusInfo, "isHealthy" | "authFailed"> | undefined>
  >;
  /** The persisted LLM config (`ipcClient.llm.getConfig()`), or null if unset. */
  llmConfig: Pick<LLMConfigV2, "languageModel" | "orchestrationBackend"> | null;
  /**
   * Readiness of the Claude Code orchestration backend (`ipcClient.llm.checkOrchestratorReadiness()`).
   * Only meaningful when `orchestrationBackend === "local-claude"`; null/undefined means "not
   * checked / inconclusive" and never raises a warning — mirrors settings-health.ts (#878/#936).
   */
  orchestratorReadiness?: OrchestratorReadiness | null;
}

/**
 * Mirrors ScreenRecorder's own `isVideoHostConnected` gate exactly, so this row always
 * explains the state of the Record button rather than guessing at it: in YakShaver
 * Anywhere (cloud-360) mode the "video host" is Identity Server sign-in; in every other
 * mode it's the YouTube connection.
 */
function deriveVideoHostStatus(inputs: StatusDashboardInputs): StatusItem {
  if (inputs.llmConfig?.orchestrationBackend === "cloud-360") {
    if (inputs.isAuthenticated) {
      return {
        level: "green",
        message: i18n.t("home:status.connected", { name: "YakShaver Anywhere" }),
      };
    }
    if (inputs.authStatus === AuthStatus.AUTHENTICATING) {
      return { level: "yellow", message: i18n.t("home:status.signingIn") };
    }
    return {
      level: "red",
      message: i18n.t("home:status.anywhereSignIn"),
    };
  }

  if (inputs.videoHostStatus === AuthStatus.AUTHENTICATED) {
    return { level: "green", message: i18n.t("home:status.connected", { name: "YouTube" }) };
  }
  if (inputs.videoHostStatus === AuthStatus.AUTHENTICATING) {
    return { level: "yellow", message: i18n.t("home:status.connecting") };
  }
  if (inputs.isVideoHostLoading) {
    return { level: "yellow", message: i18n.t("home:status.checking") };
  }
  return {
    level: "red",
    message: i18n.t("home:status.noVideoHost"),
  };
}

/**
 * Pure mapping from raw config/health reads to the dashboard rows. Each rule
 * only reports what it can positively confirm — an unknown/loading value never
 * flips a row to green, so the dashboard doesn't flash a false "all good".
 */
export function deriveStatusDashboard(inputs: StatusDashboardInputs): StatusDashboard {
  const login: StatusItem = inputs.isAuthenticated
    ? { level: "green", message: i18n.t("home:status.signedIn") }
    : inputs.authStatus === AuthStatus.AUTHENTICATING
      ? { level: "yellow", message: i18n.t("home:status.signingIn") }
      : {
          level: "yellow",
          message: i18n.t("home:status.notSynced"),
        };

  // Filter to backlog providers explicitly (mirrors mcp-status.ts's own
  // isBacklogProvider/enabled check) rather than relying on mcpHealthById only ever
  // containing entries for backlog providers — an implicit invariant that would
  // silently break if a caller ever passed health for non-backlog servers too.
  const connectedProviders = inputs.mcpServers
    .filter(isBacklogProvider)
    .filter((server) => inputs.mcpHealthById[server.id]?.isHealthy === true);
  const mcp: StatusItem =
    connectedProviders.length > 0
      ? {
          level: "green",
          message: i18n.t("home:status.connected", {
            name: connectedProviders.map((s) => s.name).join(i18n.t("common:listSeparator")),
          }),
        }
      : {
          level: "red",
          message: i18n.t("home:status.noMcp"),
        };

  const languageModel = inputs.llmConfig?.languageModel;
  const hasApiKey = Boolean(languageModel && languageModel.apiKey.trim() !== "");
  // The local-claude orchestration backend drives the backlog-creation step
  // separately from the transcription/analysis `languageModel` above — a
  // configured apiKey doesn't mean that backend is actually ready (CLI missing
  // or not signed in), and settings-health.ts (#878/#936) already treats that as
  // a distinct critical state. Reusing the same readiness signal here means this
  // row can't silently report green while the orchestrator can't actually run.
  const usesLocalClaude = inputs.llmConfig?.orchestrationBackend === "local-claude";
  const readiness = inputs.orchestratorReadiness;
  const orchestratorNotReady = usesLocalClaude && !!readiness && !readiness.ready;

  const languageModelItem: StatusItem =
    hasApiKey && !orchestratorNotReady
      ? {
          level: "green",
          message: i18n.t("home:status.connected", {
            name: languageModel?.model ?? languageModel?.provider,
          }),
        }
      : orchestratorNotReady
        ? {
            level: "red",
            message:
              readiness?.state === "not-installed"
                ? i18n.t("home:status.claudeNotFound")
                : i18n.t("home:status.claudeSignedOut"),
          }
        : {
            level: "red",
            message: i18n.t("home:status.noLanguageModel"),
          };

  return {
    login,
    videoHost: deriveVideoHostStatus(inputs),
    mcp,
    languageModel: languageModelItem,
  };
}

const DEFAULT_INPUTS: StatusDashboardInputs = {
  isAuthenticated: false,
  mcpServers: [],
  mcpHealthById: {},
  llmConfig: null,
  orchestratorReadiness: null,
};

/** Checks the MCP servers again when a stage fails or the network changes, so that a failed run
 * does not leave them shown as connected. */
function useMcpRefreshOnTrouble(): void {
  useEffect(() => {
    const refresh = () => window.dispatchEvent(new CustomEvent(MCP_HEALTH_REFRESH_EVENT));

    // Every stage change sends the whole state, so remember which failures were already handled.
    let handledFailures = "";
    const unsubscribe = ipcClient.workflow.onProgressNeo((data: unknown) => {
      const { shaveId, state } = parseWorkflowProgressNeoPayload(data);
      if (!state) return;
      const failedStages = WORKFLOW_STAGE_ORDER.filter((key) => state[key].status === "failed");
      const failures = failedStages.length > 0 ? `${shaveId}:${failedStages.join()}` : "";
      if (failures && failures !== handledFailures) refresh();
      handledFailures = failures;
    });

    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      unsubscribe();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
}

/**
 * Checks a lost MCP connection again until it is back, so that the row does not stay red after a
 * short network failure. Not while the user has to sign in: a check may then open the browser. The
 * number of checks is limited for the same reason.
 */
function useMcpRecoveryChecks({ mcpServers, mcpHealthById }: StatusDashboardInputs): void {
  const checksLeftRef = useRef(0);

  useEffect(() => {
    const health = mcpServers.filter(isBacklogProvider).map((server) => mcpHealthById[server.id]);
    if (health.some((status) => status?.isHealthy)) {
      checksLeftRef.current = MAX_RECOVERY_CHECKS;
      return;
    }
    const needsSignIn = health.some((status) => status?.authFailed);
    if (health.length === 0 || needsSignIn || checksLeftRef.current === 0) return;

    const timer = setTimeout(() => {
      checksLeftRef.current--;
      window.dispatchEvent(new CustomEvent(MCP_HEALTH_REFRESH_EVENT));
    }, RECOVERY_CHECK_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [mcpServers, mcpHealthById]);
}

/**
 * Reads the live auth/MCP/LLM state and returns the dashboard status. Re-checks on
 * mount, when the window regains focus, and on STATUS_DASHBOARD_REFRESH_EVENT, so
 * the sidebar stays in sync with changes made in Settings or via sign-in/out. The MCP
 * row is also re-checked when a run fails or the network changes, and until a lost
 * connection is back.
 *
 * `videoHostStatus` is passed in (from `YouTubeAuthContext`) rather than fetched here on
 * purpose: `ipcClient.youtube.getAuthStatus()` calls the YouTube API to resolve the channel,
 * which would mean a network round-trip on every window focus, and reading the same context
 * ScreenRecorder gates Record on keeps the row and the button in lockstep. The IPC-read
 * inputs are held as raw state so a context change re-derives without re-running any IPC.
 */
export function useStatusDashboard(
  videoHostStatus?: AuthStatus,
  isVideoHostLoading?: boolean,
): StatusDashboard {
  // Re-renders when the language changes, so the messages below follow it.
  useTranslation();
  const [inputs, setInputs] = useState<StatusDashboardInputs>(DEFAULT_INPUTS);

  // Bumped on every check() call and on unmount, so a check() that resolves after a
  // newer one started (or after unmount) is recognised as stale and its result is
  // dropped instead of overwriting fresher state / setting state on an unmounted
  // component.
  const requestIdRef = useRef(0);

  const check = useCallback(async () => {
    const requestId = ++requestIdRef.current;

    try {
      const [authState, { servers: mcpServers, healthById: mcpHealthById }, llmConfig] =
        await Promise.all([
          ipcClient.auth.identityServer
            .status()
            .catch(() => ({ status: AuthStatus.NOT_AUTHENTICATED })),
          fetchBacklogProviderHealth(),
          ipcClient.llm.getConfig().catch(() => null),
        ]);

      // Only probe Claude Code readiness when it's the selected backend — otherwise
      // it's irrelevant and we skip the spawn entirely. Shared/de-duped with
      // settings-health.ts's useSettingsTabHealth via fetchOrchestratorReadiness (see its
      // docstring) so a single window-focus event doesn't spawn the `claude --version`
      // subprocess twice when Settings is also open.
      const orchestratorReadiness =
        llmConfig?.orchestrationBackend === "local-claude"
          ? await fetchOrchestratorReadiness()
          : null;

      if (requestIdRef.current !== requestId) return; // superseded or unmounted

      setInputs({
        isAuthenticated: authState.status === AuthStatus.AUTHENTICATED,
        authStatus: authState.status,
        mcpServers,
        mcpHealthById,
        llmConfig,
        orchestratorReadiness,
      });
    } catch {
      if (requestIdRef.current !== requestId) return; // superseded or unmounted

      // Couldn't read state — fall back to the conservative all-warning defaults
      // rather than showing a misleading green.
      setInputs(DEFAULT_INPUTS);
    }
  }, []);

  useEffect(() => {
    void check();
    const onRefresh = () => void check();
    window.addEventListener("focus", onRefresh);
    window.addEventListener(STATUS_DASHBOARD_REFRESH_EVENT, onRefresh);
    window.addEventListener(MCP_HEALTH_REFRESH_EVENT, onRefresh);
    return () => {
      requestIdRef.current++; // invalidate any in-flight check() so it can't setState post-unmount
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener(STATUS_DASHBOARD_REFRESH_EVENT, onRefresh);
      window.removeEventListener(MCP_HEALTH_REFRESH_EVENT, onRefresh);
    };
  }, [check]);

  useMcpRefreshOnTrouble();
  useMcpRecoveryChecks(inputs);

  return deriveStatusDashboard({ ...inputs, videoHostStatus, isVideoHostLoading });
}
