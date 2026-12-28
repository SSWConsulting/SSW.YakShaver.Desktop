import { Globe, Plug } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { reauthorizeAndRefresh } from "@/hooks/useMcpCardActions";
import { i18n } from "@/i18n";
import type { HealthStatusInfo } from "@/types";
import { formatErrorMessage } from "@/utils";
import { translateError } from "@/utils/backend-message";
import { ipcClient } from "../../../services/ipc-client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../ui/alert-dialog";
import { buttonVariants } from "../../ui/button";
import { SettingsPageHeader } from "../SettingsPageHeader";
import { McpAzureDevOpsCard } from "./devops/mcp-devops-card";
import { McpGitHubCard } from "./github/mcp-github-card";
import { McpJiraCard } from "./jira/mcp-jira-card";
import type { MCPServerConfig } from "./McpServerForm";
import { McpWhitelistDialog } from "./McpWhitelistDialog";
import { McpCard } from "./mcp-card";
import { findDuplicateMcpServerName } from "./mcp-server-config";
import { McpServerFormCard } from "./mcp-server-form-card";

type ServerHealthStatus<T extends string = string> = Record<T, HealthStatusInfo>;

interface McpSettingsPanelProps {
  isActive?: boolean;
  onFormOpenChange?: (isOpen: boolean) => void;
  onHasEnabledServers?: (hasEnabled: boolean) => void;
  includeBuiltin?: boolean;
  viewMode: "compact" | "detailed";
}

const PRESET_ORDER: Record<string, number> = {
  [McpGitHubCard.Id]: 0,
  [McpAzureDevOpsCard.Id]: 1,
  [McpJiraCard.Id]: 2,
};

export function McpSettingsPanel({
  isActive = true,
  onHasEnabledServers,
  includeBuiltin = true,
  viewMode = "compact",
}: McpSettingsPanelProps) {
  const { t } = useTranslation(["settings", "common"]);
  const [servers, setServers] = useState<MCPServerConfig[]>([]);
  const [allServerNames, setAllServerNames] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showAddCustomMcpForm, setShowAddCustomMcpForm] = useState(false);
  const [editingServer, setEditingServer] = useState<MCPServerConfig | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [serverToDelete, setServerToDelete] = useState<{
    serverId: string;
    serverName: string;
  } | null>(null);
  const [healthStatus, setHealthStatus] = useState<ServerHealthStatus<string>>({});
  const [whitelistServer, setWhitelistServer] = useState<MCPServerConfig | null>(null);
  const connectingServerIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    const hasEnabled = servers.some(
      (server) => (includeBuiltin || !server.builtin) && server.enabled !== false,
    );
    onHasEnabledServers?.(hasEnabled);
  }, [servers, onHasEnabledServers, includeBuiltin]);

  const checkSingleServerHealth = useCallback(async (server: MCPServerConfig) => {
    if (!server.id) return;

    if (server.enabled === false) {
      setHealthStatus((prev) => ({
        ...prev,
        [server.id as string]: {
          isHealthy: false,
          isChecking: false,
          successMessage: i18n.t("settings:mcp.disabled"),
        },
      }));
      return;
    }

    setHealthStatus((prev) => ({
      ...prev,
      [server.id as string]: { isHealthy: false, isChecking: true },
    }));

    const isConnecting = connectingServerIds.current.has(server.id);

    try {
      const result = (await ipcClient.mcp.checkServerHealthAsync(server.id)) as HealthStatusInfo;
      setHealthStatus((prev) => ({
        ...prev,
        [server.id as string]: { ...result, isChecking: false },
      }));
      if (isConnecting) {
        if (result.isHealthy) {
          toast.success(i18n.t("settings:mcp.connected", { name: server.name }), {
            description: i18n.t("settings:mcp.connectedNext", { name: server.name }),
            duration: 8000,
          });
        } else if (!result.authFailed) {
          toast.error(i18n.t("settings:mcp.serverConnectFailed", { name: server.name }), {
            description: translateError(result),
          });
        }
      }
    } catch (e) {
      setHealthStatus((prev) => ({
        ...prev,
        [server.id as string]: {
          isHealthy: false,
          error: formatErrorMessage(e),
          isChecking: false,
        },
      }));
      if (isConnecting) {
        toast.error(
          i18n.t("settings:mcp.serverConnectFailedReason", {
            name: server.name,
            error: formatErrorMessage(e),
          }),
        );
      }
    } finally {
      connectingServerIds.current.delete(server.id);
    }
  }, []);

  const checkAllServersHealth = useCallback(
    async (serverList: MCPServerConfig[]) => {
      setHealthStatus((prev) => {
        const initialStatus: ServerHealthStatus<string> = { ...prev };
        serverList.forEach((server) => {
          if (!server.id) return;
          if (server.enabled !== false) {
            initialStatus[server.id] = { isHealthy: false, isChecking: true };
          } else {
            initialStatus[server.id] = {
              isHealthy: false,
              isChecking: false,
              successMessage: i18n.t("settings:mcp.disabled"),
            };
          }
        });

        return initialStatus;
      });

      for (const server of serverList) {
        if (server.enabled === false || !server.id) continue;
        await checkSingleServerHealth(server);
      }
    },
    [checkSingleServerHealth],
  );

  const loadServers = useCallback(
    async (options?: {
      includeBuiltin?: boolean;
      serverIdToRefresh?: string;
      skipHealthCheck?: boolean;
    }) => {
      setIsLoading(true);
      try {
        const list = await ipcClient.mcp.listServers();
        setAllServerNames(list.map((server) => server.name));
        const filteredList = options?.includeBuiltin
          ? list
          : list.filter((server) => !server.builtin);
        setServers(filteredList);

        if (options?.serverIdToRefresh) {
          const server = filteredList.find((s) => s.id === options.serverIdToRefresh);
          if (server) {
            await checkSingleServerHealth(server);
          }
        } else if (!options?.skipHealthCheck) {
          await checkAllServersHealth(filteredList);
        }
      } catch (e) {
        toast.error(i18n.t("settings:mcp.loadFailed", { error: formatErrorMessage(e) }));
      } finally {
        setIsLoading(false);
      }
    },
    [checkAllServersHealth, checkSingleServerHealth],
  );

  useEffect(() => {
    if (isActive) {
      void loadServers();
    }
  }, [isActive, loadServers]);

  const confirmDeleteServer = useCallback((serverId: string, serverName: string) => {
    setServerToDelete({ serverId, serverName });
    setDeleteConfirmOpen(true);
  }, []);

  const openWhitelistDialog = useCallback((server: MCPServerConfig) => {
    if (server.builtin) return;
    setWhitelistServer(server);
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!serverToDelete) return;

    setIsLoading(true);
    setDeleteConfirmOpen(false);

    try {
      await ipcClient.mcp.removeServerAsync(serverToDelete.serverId);
      toast.success(i18n.t("settings:mcp.removed", { name: serverToDelete.serverName }));
      await loadServers({ skipHealthCheck: true });
    } catch (e) {
      toast.error(i18n.t("settings:mcp.removeFailed", { error: formatErrorMessage(e) }));
    } finally {
      setIsLoading(false);
      setServerToDelete(null);
    }
  }, [serverToDelete, loadServers]);

  async function toggleSettings(
    serverId: string,
    status: boolean,
    configLocal: MCPServerConfig,
  ): Promise<void> {
    const updatedConfig = { ...configLocal, enabled: status };
    await ipcClient.mcp.updateServerAsync(serverId, updatedConfig);
    await loadServers({ serverIdToRefresh: serverId });
  }

  async function handleSubmit(config: MCPServerConfig): Promise<void> {
    setIsLoading(true);
    try {
      if (config.id) {
        await ipcClient.mcp.updateServerAsync(config.id, config);
        toast.success(i18n.t("settings:mcp.updated", { name: config.name }));
        setShowAddCustomMcpForm(false);
        setEditingServer(null);
        await loadServers({ serverIdToRefresh: config.id });
      } else {
        const result = await ipcClient.mcp.addServerAsync(config);
        toast.success(i18n.t("settings:mcp.added", { name: config.name }));
        setShowAddCustomMcpForm(false);
        setEditingServer(null);
        await loadServers({ serverIdToRefresh: result.data.id });
      }
    } catch (e) {
      toast.error(i18n.t("settings:mcp.saveFailed", { error: formatErrorMessage(e) }));
    } finally {
      setIsLoading(false);
    }

    return Promise.resolve();
  }

  async function handleSubmitMany(configs: MCPServerConfig[]): Promise<void> {
    setIsLoading(true);
    const addedServerIds: string[] = [];

    try {
      const duplicate = findDuplicateMcpServerName(allServerNames, configs);
      if (duplicate) {
        throw new Error(i18n.t("settings:mcp.nameExists", { name: duplicate }));
      }

      for (const config of configs) {
        const result = await ipcClient.mcp.addServerAsync(config);
        addedServerIds.push(result.data.id);
      }

      toast.success(i18n.t("settings:mcp.manyAdded", { total: configs.length }));
      setShowAddCustomMcpForm(false);
      setEditingServer(null);
      await loadServers({ skipHealthCheck: true });
    } catch (error) {
      for (const serverId of addedServerIds.reverse()) {
        try {
          await ipcClient.mcp.removeServerAsync(serverId);
        } catch (rollbackError) {
          console.error(`Failed to roll back MCP server '${serverId}':`, rollbackError);
        }
      }
      toast.error(i18n.t("settings:mcp.importFailed", { error: formatErrorMessage(error) }));
      await loadServers({ skipHealthCheck: true });
    } finally {
      setIsLoading(false);
    }
  }

  function handleCancel(): void {
    setShowAddCustomMcpForm(false);
    setEditingServer(null);
  }

  async function handleOnConnect(serverId: string, configLocal: MCPServerConfig): Promise<void> {
    connectingServerIds.current.add(serverId);
    try {
      await toggleSettings(serverId, true, configLocal);
    } catch (e) {
      connectingServerIds.current.delete(serverId);
      throw e;
    }
  }

  async function handleOnDisconnect(serverId: string, configLocal: MCPServerConfig): Promise<void> {
    await ipcClient.mcp.clearTokensAsync(serverId);
    await toggleSettings(serverId, false, configLocal);
  }

  const handlePresetCardChange = useCallback(
    (cardId: string, config: MCPServerConfig) => {
      if (config.enabled) connectingServerIds.current.add(cardId);
      void loadServers({ serverIdToRefresh: cardId });
    },
    [loadServers],
  );

  const sortedServers = useMemo(() => {
    return [...servers].sort((a, b) => {
      const aEnabled = a.enabled !== false ? 0 : 1;
      const bEnabled = b.enabled !== false ? 0 : 1;
      if (aEnabled !== bEnabled) return aEnabled - bEnabled;

      const aOrder = PRESET_ORDER[a.id ?? ""] ?? 3;
      const bOrder = PRESET_ORDER[b.id ?? ""] ?? 3;
      if (aOrder !== bOrder) return aOrder - bOrder;

      return a.name.localeCompare(b.name);
    });
  }, [servers]);

  function getHealthStatus(serverId?: string | null): HealthStatusInfo | null {
    if (!serverId) return null;

    return healthStatus[serverId] || null;
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {viewMode === "detailed" ? (
        <div className="mb-4">
          <SettingsPageHeader
            icon={Plug}
            title={t("tabs.mcp")}
            description={t("mcp.description")}
          />
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-4 mb-4">
        {sortedServers.map((server) => {
          if (server.id === McpGitHubCard.Id) {
            return (
              <McpGitHubCard
                key={server.id}
                config={server}
                onChange={(config) => handlePresetCardChange(McpGitHubCard.Id, config)}
                healthInfo={getHealthStatus(server.id)}
                onTools={() => openWhitelistDialog(server)}
                viewMode={viewMode}
              />
            );
          }
          if (server.id === McpAzureDevOpsCard.Id) {
            return (
              <McpAzureDevOpsCard
                key={server.id}
                config={server}
                onChange={(config) => handlePresetCardChange(McpAzureDevOpsCard.Id, config)}
                healthInfo={getHealthStatus(server.id)}
                onTools={() => openWhitelistDialog(server)}
                viewMode={viewMode}
              />
            );
          }
          if (server.id === McpJiraCard.Id) {
            return (
              <McpJiraCard
                key={server.id}
                config={server}
                onChange={(config) => handlePresetCardChange(McpJiraCard.Id, config)}
                healthInfo={getHealthStatus(server.id)}
                onTools={() => openWhitelistDialog(server)}
                viewMode={viewMode}
              />
            );
          }
          return (
            <McpCard
              key={server.id}
              onDelete={() => confirmDeleteServer(String(server.id), server.name)}
              healthInfo={getHealthStatus(server.id)}
              icon={<Globe />}
              config={server}
              onTools={() => openWhitelistDialog(server)}
              onConnect={() => handleOnConnect(String(server.id), server)}
              onDisconnect={() => handleOnDisconnect(String(server.id), server)}
              onReauthorize={() =>
                reauthorizeAndRefresh(String(server.id), () =>
                  loadServers({ serverIdToRefresh: String(server.id) }),
                )
              }
              onUpdate={async (newConfig) => {
                setEditingServer(server);
                await handleSubmit(newConfig);
              }}
              viewMode={viewMode}
            />
          );
        })}
      </div>
      {!showAddCustomMcpForm && (
        <div className="flex flex-col items-center mb-4">
          <span className="font-light text-sm my-4">{t("mcp.or")}</span>
          {/* biome-ignore lint : lint message can be ignored for now as we don't support fully keyboard navigation and waiting for new designs */}
          <div
            className={`w-full max-w-xl cursor-pointer mt-2 flex items-center justify-center rounded-lg border border-[rgba(255,255,255,0.24)] bg-[rgba(255,255,255,0.04)] py-4 px-6 opacity-100 text-base font-medium text-center select-none transition hover:bg-[rgba(255,255,255,0.08)]`}
            onClick={() => {
              setShowAddCustomMcpForm(true);
            }}
          >
            {t("mcp.addCustom")}
          </div>
        </div>
      )}

      {showAddCustomMcpForm && (
        <McpServerFormCard
          initialData={editingServer ?? null}
          viewMode={"add"}
          onSubmit={handleSubmit}
          onSubmitMany={handleSubmitMany}
          onCancel={handleCancel}
          isLoading={isLoading}
        />
      )}

      <McpWhitelistDialog
        server={whitelistServer}
        onClose={() => setWhitelistServer(null)}
        onSaved={async () => {
          const serverId = whitelistServer?.id;
          setWhitelistServer(null);
          if (serverId) {
            await loadServers({ serverIdToRefresh: serverId });
          } else {
            await loadServers();
          }
        }}
      />

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("mcp.deleteTitle", { name: serverToDelete?.serverName })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("mcp.deleteMessage", { name: serverToDelete?.serverName })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              className={buttonVariants({ variant: "destructiveOutline" })}
            >
              {t("mcp.deleteServer")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
