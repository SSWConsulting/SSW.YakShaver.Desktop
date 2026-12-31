import type { LLMConfigV2 } from "@shared/types/llm";
import {
  checkServerHealthWithTimeout,
  fetchBacklogProviderHealth,
  isBacklogProvider,
} from "@/components/home/mcp-status";
import { fetchOrchestratorReadiness } from "@/components/settings/settings-health";
import { ipcClient } from "@/services/ipc-client";

/** Something a shave cannot succeed without, and that only the user can set up. */
export type ShaveRequirement =
  | "videoHost"
  | "languageModel"
  | "transcriptionModel"
  | "claudeCode"
  | "mcpMissing"
  | "mcpUnreachable";

/** The Settings tab where each requirement is set up. */
export const REQUIREMENT_SETTINGS_TAB = {
  videoHost: "videoHost",
  languageModel: "llm",
  transcriptionModel: "llm",
  claudeCode: "llm",
  mcpMissing: "mcp",
  mcpUnreachable: "mcp",
} as const satisfies Record<ShaveRequirement, string>;

/**
 * Returns what is missing for a shave to succeed. Only reports what is certain: when a check itself
 * fails, the shave may start. Not for YakShaver Anywhere, which runs with its own setup.
 */
export async function findMissingRequirements(
  isVideoHostConnected: boolean,
): Promise<ShaveRequirement[]> {
  const [modelRequirements, mcpRequirement] = await Promise.all([
    findMissingModels().catch(() => []),
    findMissingMcp().catch(() => undefined),
  ]);
  return [
    ...(isVideoHostConnected ? [] : (["videoHost"] as const)),
    ...modelRequirements,
    ...(mcpRequirement ? [mcpRequirement] : []),
  ];
}

async function findMissingModels(): Promise<ShaveRequirement[]> {
  const config = await ipcClient.llm.getConfig();
  const missing: ShaveRequirement[] = [];
  if (!hasApiKey(config?.languageModel)) missing.push("languageModel");
  if (!hasApiKey(config?.transcriptionModel)) missing.push("transcriptionModel");
  if (config?.orchestrationBackend === "local-claude") {
    // "not-authenticated" does not count, because it can be wrong: on macOS the sign-in is in the
    // Keychain, where the check cannot see it.
    const readiness = await fetchOrchestratorReadiness();
    if (readiness?.state === "not-installed") missing.push("claudeCode");
  }
  return missing;
}

function hasApiKey(model: LLMConfigV2["languageModel"] | undefined): boolean {
  return Boolean(model?.apiKey.trim());
}

async function findMissingMcp(): Promise<ShaveRequirement | undefined> {
  const { servers, healthById } = await fetchBacklogProviderHealth();
  if (Object.values(healthById).some((health) => health?.isHealthy)) return undefined;

  // The user's own server may be the one that creates the work items.
  const customServers = servers.filter(
    (server) => !server.builtin && server.enabled !== false && !isBacklogProvider(server),
  );
  const customHealth = await Promise.all(
    customServers.map((server) => checkServerHealthWithTimeout(server.id)),
  );
  if (customHealth.some((health) => health.isHealthy)) return undefined;

  const hasServer = customServers.length > 0 || Object.keys(healthById).length > 0;
  return hasServer ? "mcpUnreachable" : "mcpMissing";
}
