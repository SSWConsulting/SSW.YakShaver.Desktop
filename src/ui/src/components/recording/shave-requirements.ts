import { checkServerHealthWithTimeout } from "@/components/home/mcp-status";
import { fetchOrchestratorReadiness, hasApiKey } from "@/components/settings/settings-health";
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

async function findMissingMcp(): Promise<ShaveRequirement | undefined> {
  // Not only the presets, because the user's own server may be the one that creates the work items.
  const servers = (await ipcClient.mcp.listServers()).filter(
    (server) => !server.builtin && server.enabled !== false,
  );
  if (servers.length === 0) return "mcpMissing";

  // One working server is enough, so do not wait for the slow ones.
  const checks = servers.map(async (server) => {
    const { isHealthy } = await checkServerHealthWithTimeout(server.id);
    if (!isHealthy) throw new Error(`${server.name} cannot be reached`);
  });
  return await Promise.any(checks).then(
    () => undefined,
    () => "mcpUnreachable" as const,
  );
}
