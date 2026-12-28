import { PRESET_MCP_SERVERS, PRESET_SERVER_IDS } from "@shared/mcp/preset-servers";
import type { TFunction } from "i18next";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingState } from "@/components/common/LoadingState";
import { HealthStatus } from "@/components/health-status/health-status";
import { Button } from "@/components/ui/button";
import type { HealthStatusInfo } from "@/types";
import { translateError, translateMessage } from "@/utils/backend-message";
import { type MCPServerConfig, McpServerFormWrapper } from "./McpServerForm";

/** Presets are stored with an English description, which is translated only while unedited. */
const PRESET_DESCRIPTION_KEYS = {
  [PRESET_SERVER_IDS.GITHUB]: "mcp.presets.github",
  [PRESET_SERVER_IDS.AZURE_DEVOPS]: "mcp.presets.azureDevOps",
  [PRESET_SERVER_IDS.JIRA]: "mcp.presets.jira",
} as const;

function getDescription(config: MCPServerConfig, t: TFunction<"settings">): string | undefined {
  const preset = PRESET_MCP_SERVERS.find(
    ({ id, description }) => id === config.id && description === config.description,
  );
  const key = Object.entries(PRESET_DESCRIPTION_KEYS).find(([id]) => id === preset?.id)?.[1];
  return key ? t(key) : config.description;
}

interface McpCardProps {
  icon: React.ReactElement;
  isReadOnly?: boolean;
  config: MCPServerConfig;
  healthInfo?: HealthStatusInfo | null;
  onDisconnect?: () => void;
  onConnect?: () => void;
  onReauthorize?: () => void | Promise<void>;
  onDelete?: () => void;
  hideDelete?: boolean;
  onUpdate?: (data: MCPServerConfig) => Promise<void>;
  onTools?: () => void;
  viewMode: "compact" | "detailed";
  extraContent?: React.ReactNode;
  /** Replaces the default Connect button when provided */
  renderConnectButton?: () => React.ReactNode;
}

export function McpCard({
  icon,
  config,
  onConnect,
  onDisconnect,
  onReauthorize,
  onDelete,
  hideDelete,
  onUpdate,
  isReadOnly,
  onTools,
  healthInfo = null,
  viewMode = "compact",
  extraContent,
  renderConnectButton,
}: McpCardProps) {
  const { t } = useTranslation(["settings", "common"]);
  const description = getDescription(config, t);
  const [showSettings, setShowSettings] = useState(false);
  const [isReauthorizing, setIsReauthorizing] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  // Auth-failed servers show Reauthorize in place of Disconnect (#982).
  const showReauthorize = Boolean(healthInfo?.authFailed && onReauthorize);

  // Latch a stable button for the whole re-auth round-trip so it doesn't
  // flicker through other states while the parent re-checks health (#982).
  const handleReauthorizeClick = async () => {
    if (isReauthorizing) return;
    setIsReauthorizing(true);
    try {
      await onReauthorize?.();
    } finally {
      setIsReauthorizing(false);
    }
  };
  return (
    <>
      {/* biome-ignore lint : lint message can be ignored for now as we don't support fully keyboard navigation and waiting for new designs */}
      <div
        className={`flex flex-col rounded-lg border border-[rgba(255,255,255,0.24)] bg-[rgba(255,255,255,0.04)] pt-4 pr-6 pb-4 pl-6 opacity-100 transition-colors duration-150 hover:bg-[rgba(255,255,255,0.08)] hover:border-white/40 ${isReadOnly ? "cursor-default" : "cursor-pointer"}`}
        onClick={(e) => {
          if (!isReadOnly && !actionsRef.current?.contains(e.target as Node | null))
            setShowSettings(!showSettings);
        }}
      >
        {!showSettings && (
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center">
              {healthInfo && (
                <HealthStatus
                  isChecking={healthInfo.isChecking}
                  isDisabled={!config.enabled}
                  isHealthy={healthInfo.isHealthy}
                  successMessage={translateMessage(
                    healthInfo.successMessage,
                    healthInfo.messageCode,
                    healthInfo.messageParams,
                  )}
                  authFailed={healthInfo.authFailed}
                  error={translateError(healthInfo)}
                  className="mr-4"
                />
              )}
              <span className="size-8 flex items-center justify-center">{icon}</span>
              <div className="flex flex-col ml-4">
                <span className="text-base font-medium">{config.name}</span>
                {description && <span className="text-sm text-gray-400">{description}</span>}
              </div>
            </div>

            <div ref={actionsRef} className="flex items-center gap-2">
              {viewMode === "detailed" && onTools && (
                <Button variant="outline" onClick={() => onTools()}>
                  {t("mcp.card.tools")}
                </Button>
              )}
              {isReauthorizing ? (
                <Button variant="warningOutline" className="min-w-28" disabled>
                  <LoadingState inline className="size-4 shrink-0" />
                  {t("mcp.card.reauthorizing")}
                </Button>
              ) : (
                <>
                  {!config.enabled && renderConnectButton && renderConnectButton()}
                  {!config.enabled && !renderConnectButton && (
                    <Button
                      variant="outline"
                      className="w-28 cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onConnect?.();
                      }}
                    >
                      {t("common:connect")}
                    </Button>
                  )}
                  {config.enabled &&
                    (showReauthorize ? (
                      <Button
                        variant="warningOutline"
                        className="w-28 cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleReauthorizeClick();
                        }}
                      >
                        {t("mcp.card.reauthorize")}
                      </Button>
                    ) : (
                      <Button
                        variant="destructiveOutline"
                        className="w-28 cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDisconnect?.();
                        }}
                      >
                        {t("common:disconnect")}
                      </Button>
                    ))}
                </>
              )}
            </div>
          </div>
        )}

        {showSettings && !isReadOnly && (
          <>
            {/* biome-ignore lint : no need to implement keyboard navigation for now */}
            <div onClick={(e) => e.stopPropagation()}>
              <McpServerFormWrapper
                isEditing={true}
                initialData={config}
                onCancel={() => {
                  setShowSettings(false);
                }}
                onSubmit={(data) => {
                  setShowSettings(false);

                  return onUpdate?.(data) ?? Promise.resolve();
                }}
                onDelete={
                  onDelete ??
                  (() => {
                    setShowSettings(false);
                  })
                }
                hideDeleteServerButton={hideDelete}
                isLoading={false}
              />
            </div>
          </>
        )}
        {extraContent}
      </div>
    </>
  );
}
