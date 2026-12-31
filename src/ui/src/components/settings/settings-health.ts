import { PRESET_SERVER_IDS } from "@shared/mcp/preset-servers";
import type { LLMConfigV2, OrchestratorReadiness } from "@shared/types/llm";
import type { MCPServerConfig } from "@shared/types/mcp";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  checkServerHealthWithTimeout,
  MCP_HEALTH_REFRESH_EVENT,
} from "@/components/home/mcp-status";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import type { HealthStatusInfo } from "@/types";

/**
 * #878 — surfacing unhealthy/invalid Settings configuration on the side nav.
 *
 * A single shared source of truth for "which Settings page has a critical
 * configuration problem", so the nav indicators (and any per-page banner that
 * reuses this) stay consistent. The detection (`deriveSettingsHealth`) is a pure
 * function so it can be unit-tested without IPC; `useSettingsTabHealth` wires it
 * to the live `ipcClient` reads.
 */

/** Window event the nav listens for to re-check health (e.g. after a settings
 * change elsewhere reconnects a provider or saves a key). */
export const SETTINGS_HEALTH_REFRESH_EVENT = "yakshaver:settings-health-refresh";

/** Backlog-provider MCP server ids (GitHub / Azure DevOps / Jira presets). Only
 * these surface a critical "can't create work items" state — an unrelated custom
 * MCP server going unhealthy is not a critical Settings misconfiguration. */
const BACKLOG_PROVIDER_IDS = new Set<string>(Object.values(PRESET_SERVER_IDS));

/**
 * De-duplicates concurrent `checkOrchestratorReadiness()` callers into a single
 * in-flight round, mirroring `fetchBacklogProviderHealth` in mcp-status.ts.
 *
 * `checkOrchestratorReadiness` spawns a real `claude --version` child process
 * (claude-readiness.ts). Both this hook and the sidebar `StatusDashboard` (#948)
 * probe it on the same triggers (mount/focus/refresh-event), and the sidebar is
 * now always mounted (rendered on every route via Layout) — so without sharing
 * the in-flight promise here, a single window-focus event with Settings open
 * would spawn that subprocess twice concurrently. A caller that wants an
 * explicit, uncached re-check (e.g. a manual "recheck" button) should keep
 * calling `ipcClient.llm.checkOrchestratorReadiness()` directly instead.
 */
let inFlightReadinessCheck: Promise<OrchestratorReadiness | null> | null = null;

export function fetchOrchestratorReadiness(): Promise<OrchestratorReadiness | null> {
  if (inFlightReadinessCheck) return inFlightReadinessCheck;

  inFlightReadinessCheck = ipcClient.llm
    .checkOrchestratorReadiness()
    .catch(() => null)
    .finally(() => {
      inFlightReadinessCheck = null;
    });

  return inFlightReadinessCheck;
}

/** Whether a model is set up. Without a key it cannot be used. */
export function hasApiKey(model: LLMConfigV2["languageModel"] | undefined): boolean {
  return Boolean(model?.apiKey.trim());
}

export interface SettingsTabHealth {
  tabId: string;
  severity: "critical";
  /** Human-readable explanation shown in the nav tooltip / aria-label. */
  message: string;
}

export type SettingsHealthMap = Readonly<Record<string, SettingsTabHealth | undefined>>;

export interface SettingsHealthInputs {
  /** The persisted LLM config (`ipcClient.llm.getConfig()`), or null if unset. */
  llmConfig: Pick<LLMConfigV2, "languageModel" | "orchestrationBackend"> | null;
  /**
   * Readiness of the Claude Code orchestration backend (`ipcClient.llm.checkOrchestratorReadiness()`).
   * Only meaningful when `orchestrationBackend === "local-claude"`; null/undefined means "not
   * checked / inconclusive" and never raises a warning.
   */
  orchestratorReadiness?: OrchestratorReadiness | null;
  /** Configured MCP servers (`ipcClient.mcp.listServers()`). */
  mcpServers: ReadonlyArray<Pick<MCPServerConfig, "id" | "name" | "enabled">>;
  /** Health by server id; only an explicit `isHealthy === false` counts as down
   * (an undefined/still-loading entry is NOT treated as disconnected, so the nav
   * never flashes a false warning while checks are in flight). */
  mcpHealthById: Readonly<Record<string, Pick<HealthStatusInfo, "isHealthy"> | undefined>>;
}

function isEnabledBacklogProvider(server: Pick<MCPServerConfig, "id" | "enabled">) {
  return server.enabled !== false && BACKLOG_PROVIDER_IDS.has(server.id);
}

/**
 * Pure mapping from raw config reads to the per-tab critical-state map. Each rule
 * is deliberately conservative: it only reports a problem it can positively
 * confirm from the data, never on an unknown/loading value.
 */
export function deriveSettingsHealth(inputs: SettingsHealthInputs): SettingsHealthMap {
  const map: Record<string, SettingsTabHealth> = {};

  // Model Settings — no usable language model means the core transcribe/analyse
  // pipeline cannot run, so a missing model or empty API key is critical.
  if (!hasApiKey(inputs.llmConfig?.languageModel)) {
    map.llm = {
      tabId: "llm",
      severity: "critical",
      message: i18n.t("settings:health.noApiKey"),
    };
  }

  // Orchestrator — when Claude Code is the chosen backend but it isn't ready (CLI missing or not
  // signed in), the backlog-creation step will fail. Only flag on a positive not-ready result, and
  // never override the more fundamental missing-model message on the same tab.
  const readiness = inputs.orchestratorReadiness;
  if (
    !map.llm &&
    inputs.llmConfig?.orchestrationBackend === "local-claude" &&
    readiness &&
    !readiness.ready
  ) {
    // Keep the nav-tooltip message terse (the full install/sign-in guidance lives in the inline
    // warning on the Model Settings page); a long message overflows the small hover tooltip.
    map.llm = {
      tabId: "llm",
      severity: "critical",
      message:
        readiness.state === "not-installed"
          ? i18n.t("settings:health.claudeNotFound")
          : i18n.t("settings:health.claudeSignedOut"),
    };
  }

  // MCP Settings — an enabled backlog provider that is confirmed disconnected
  // means new work items can't be created (mirrors the Home banner, #869).
  const disconnected = inputs.mcpServers
    .filter(isEnabledBacklogProvider)
    .filter((server) => inputs.mcpHealthById[server.id]?.isHealthy === false)
    .map((server) => server.name);
  if (disconnected.length > 0) {
    map.mcp = {
      tabId: "mcp",
      severity: "critical",
      message: i18n.t("settings:health.providersDisconnected", {
        count: disconnected.length,
        names: disconnected.join(i18n.t("common:listSeparator")),
      }),
    };
  }

  return map;
}

/**
 * Reads the live configuration and returns the per-tab critical-state map.
 * Re-checks when the dialog opens, when the window regains focus, and on the
 * SETTINGS_HEALTH_REFRESH_EVENT, so the nav stays in sync with changes made on
 * the pages themselves.
 */
export function useSettingsTabHealth(open: boolean): SettingsHealthMap {
  // Re-renders on a language change, so messages already on screen are re-derived in the new one.
  useTranslation();
  const [inputs, setInputs] = useState<SettingsHealthInputs | null>(null);

  const check = useCallback(async () => {
    try {
      const [llmConfig, mcpServers] = await Promise.all([
        ipcClient.llm.getConfig().catch(() => null),
        ipcClient.mcp.listServers().catch(() => [] as MCPServerConfig[]),
      ]);

      // Only probe Claude Code readiness when it's the selected backend — otherwise it's irrelevant
      // and we skip the spawn entirely. Shared/de-duped with the sidebar StatusDashboard via
      // fetchOrchestratorReadiness (see its docstring) so a single focus event doesn't spawn the
      // `claude --version` subprocess twice.
      const orchestratorReadiness =
        llmConfig?.orchestrationBackend === "local-claude"
          ? await fetchOrchestratorReadiness()
          : null;

      // Only probe health for the enabled backlog providers we might flag.
      const backlog = mcpServers.filter(isEnabledBacklogProvider);
      const mcpHealthById: Record<string, HealthStatusInfo | undefined> = {};
      await Promise.all(
        backlog.map(async (server) => {
          try {
            // Bounded by the shared timeout helper (address review #949 follow-up): without it, a
            // wedged (hung, not crashed) MCP server would leave this Promise.all branch pending
            // forever, freezing the Settings-nav health indicator on stale data — the same failure
            // mode mcp-status.ts's fetchBacklogProviderHealth already guards against.
            mcpHealthById[server.id] = await checkServerHealthWithTimeout(server.id);
          } catch {
            // A failed probe is inconclusive, not "disconnected" — leave undefined
            // so deriveSettingsHealth doesn't raise a false critical state.
            mcpHealthById[server.id] = undefined;
          }
        }),
      );

      setInputs({ llmConfig, mcpServers, mcpHealthById, orchestratorReadiness });
    } catch {
      // Couldn't read config — say nothing rather than show a misleading indicator.
      setInputs(null);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    void check();
    const onRefresh = () => void check();
    window.addEventListener("focus", onRefresh);
    window.addEventListener(SETTINGS_HEALTH_REFRESH_EVENT, onRefresh);
    window.addEventListener(MCP_HEALTH_REFRESH_EVENT, onRefresh);
    return () => {
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener(SETTINGS_HEALTH_REFRESH_EVENT, onRefresh);
      window.removeEventListener(MCP_HEALTH_REFRESH_EVENT, onRefresh);
    };
  }, [open, check]);

  return inputs ? deriveSettingsHealth(inputs) : {};
}
