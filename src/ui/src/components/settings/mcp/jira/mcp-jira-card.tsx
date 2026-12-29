import { JIRA_PRESET_CONFIG, PRESET_SERVER_IDS } from "@shared/mcp/preset-servers";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useClipboard } from "@/hooks/useClipboard";
import { useMcpCardActions } from "@/hooks/useMcpCardActions";
import { i18n } from "@/i18n";
import type { HealthStatusInfo } from "@/types";
import type { MCPServerConfig } from "../McpServerForm";
import { McpCard } from "../mcp-card";
import { AtlassianIcon } from "./atlassian";

const YAKSHAVER_DOMAIN = "https://api.yakshaver.ai/**";

interface McpJiraCardProps {
  config?: MCPServerConfig;
  onChange?: (config: MCPServerConfig) => void;
  healthInfo?: HealthStatusInfo | null;
  onTools?: () => void;
  viewMode: "compact" | "detailed";
}

McpJiraCard.Name = "Jira";
McpJiraCard.Id = PRESET_SERVER_IDS.JIRA;

export function McpJiraCard({ config, onChange, healthInfo, onTools, viewMode }: McpJiraCardProps) {
  const { t } = useTranslation(["settings", "common"]);
  const configLocal = config ?? JIRA_PRESET_CONFIG;

  const [setupExpanded, setSetupExpanded] = useState(false);
  const { copyToClipboard, copied } = useClipboard();

  const { handleOnConnect, handleOnDisconnect, handleOnReauthorize } = useMcpCardActions(
    McpJiraCard.Id,
    configLocal,
    onChange,
  );

  function handleDisconnect() {
    setSetupExpanded(false);
    handleOnDisconnect();
  }

  async function handleCopyDomain(): Promise<void> {
    await copyToClipboard(YAKSHAVER_DOMAIN, i18n.t("settings:mcp.jira.domainCopied"));
  }

  const setupSection =
    setupExpanded && !configLocal.enabled ? (
      <div className="mt-4">
        <div className="flex flex-col gap-3 rounded-md border border-white/10 bg-white/5 p-3">
          <p className="text-sm font-semibold text-white/90">{t("mcp.jira.title")}</p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            <Trans
              t={t}
              i18nKey="mcp.jira.instructions"
              components={{
                admin: (
                  // biome-ignore lint/a11y/useAnchorContent: Trans supplies the link text
                  <a
                    href="https://admin.atlassian.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300"
                  />
                ),
                icon: <ExternalLink className="size-3" />,
                path: <span className="text-white/70" />,
              }}
            />
          </p>
          <div className="flex items-center gap-2 rounded bg-black/20 px-2 py-1.5">
            <code className="text-xs text-blue-300 flex-1">{YAKSHAVER_DOMAIN}</code>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 shrink-0"
              onClick={handleCopyDomain}
              title={t("mcp.jira.copyDomain")}
            >
              {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            </Button>
          </div>
          <div className="flex justify-end">
            <Button
              variant="default"
              className="w-28 cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                handleOnConnect();
              }}
            >
              {t("common:connect")}
            </Button>
          </div>
        </div>
      </div>
    ) : null;

  function renderSetupButton() {
    return (
      <Button
        variant="outline"
        className="w-28 cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          setSetupExpanded((prev) => !prev);
        }}
      >
        {setupExpanded ? t("common:cancel") : t("mcp.jira.setUp")}
      </Button>
    );
  }

  return (
    <McpCard
      isReadOnly
      icon={<AtlassianIcon className="size-8" />}
      config={configLocal}
      healthInfo={healthInfo}
      onDisconnect={handleDisconnect}
      onReauthorize={handleOnReauthorize}
      onTools={onTools}
      viewMode={viewMode}
      extraContent={setupSection}
      renderConnectButton={renderSetupButton}
    />
  );
}
