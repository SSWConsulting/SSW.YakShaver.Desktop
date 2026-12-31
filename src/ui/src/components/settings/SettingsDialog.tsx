import { Settings } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { OPEN_SETTINGS_TAB_EVENT } from "@/lib/settings-navigation";
import { MCP_HEALTH_REFRESH_EVENT } from "../home/mcp-status";
import { STATUS_DASHBOARD_REFRESH_EVENT } from "../layout/status-dashboard";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { ScrollArea } from "../ui/scroll-area";
import { AccountSettingsPanel } from "./account/AccountSettingsPanel";
import { AdvancedSettingsPanel } from "./advanced/AdvancedSettingsPanel";
import { CustomPromptSettingsPanel } from "./custom-prompt/CustomPromptManager";
import { GeneralSettingsPanel } from "./general/GeneralSettingsPanel";
import { LLMSettingsPanel } from "./llm/LLMSettingsPanel";
import { McpSettingsPanel } from "./mcp/McpServerManager";
import { ReleaseChannelSettingsPanel } from "./release-channels/ReleaseChannelSettingsPanel";
import { SettingsNav } from "./SettingsNav";
import { useSettingsTabHealth } from "./settings-health";
import { VideoHostSettingsPanel } from "./video-host/VideoHostSettingsPanel";

const SETTINGS_PANEL_ID = "settings-tabpanel";

type LeaveHandler = () => Promise<boolean>;

const TABS = [
  { id: "general", labelKey: "tabs.general" },
  { id: "videoHost", labelKey: "tabs.videoHost" },
  { id: "llm", labelKey: "tabs.llm" },
  { id: "mcp", labelKey: "tabs.mcp" },
  { id: "prompts", labelKey: "tabs.prompts" },
  { id: "advanced", labelKey: "tabs.advanced" },
  { id: "account", labelKey: "tabs.account" },
  { id: "release", labelKey: "tabs.release" },
] as const;

const TAB_ALIASES: Record<string, string> = {
  github: "mcp",
  hotkeys: "general",
  language: "llm",
  telemetry: "account",
  toolApproval: "general",
  transcription: "llm",
};

export function SettingsDialog() {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(false);
  const [activeTabId, setActiveTabId] = useState<string>(TABS[0]?.id ?? "release");
  const leaveHandlerRef = useRef<LeaveHandler | null>(null);
  const wasOpenRef = useRef(false);

  // #869 AC4 / #948: when the dialog closes (e.g. after reconnecting an MCP
  // provider, signing in, or saving a language model), tell the Home banner and
  // the sidebar status dashboard to re-check so they stay accurate.
  useEffect(() => {
    if (wasOpenRef.current && !open) {
      window.dispatchEvent(new CustomEvent(MCP_HEALTH_REFRESH_EVENT));
      window.dispatchEvent(new CustomEvent(STATUS_DASHBOARD_REFRESH_EVENT));
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    const handleOpenTab = (e: Event) => {
      if (!(e instanceof CustomEvent)) {
        return;
      }

      const requestedTabId = e.detail?.tabId;
      if (typeof requestedTabId !== "string") {
        return;
      }

      const tabId = TAB_ALIASES[requestedTabId] ?? requestedTabId;
      if (!TABS.some((tab) => tab.id === tabId)) {
        return;
      }

      setOpen(true);
      setActiveTabId(tabId);
    };
    window.addEventListener(OPEN_SETTINGS_TAB_EVENT, handleOpenTab);
    return () => window.removeEventListener(OPEN_SETTINGS_TAB_EVENT, handleOpenTab);
  }, []);

  const registerLeaveHandler = useCallback((handler: LeaveHandler | null) => {
    leaveHandlerRef.current = handler;
  }, []);

  const attemptClose = useCallback(() => {
    if (!leaveHandlerRef.current) {
      setOpen(false);
      return;
    }

    void (async () => {
      const canClose = await leaveHandlerRef.current?.();
      if (canClose) {
        registerLeaveHandler(null);
        setOpen(false);
      } else {
        setOpen(true);
      }
    })();
  }, [registerLeaveHandler]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        attemptClose();
        return;
      }
      setOpen(true);
    },
    [attemptClose],
  );

  const attemptTabChange = useCallback(
    (tabId: string) => {
      if (tabId === activeTabId) return;

      if (!leaveHandlerRef.current) {
        setActiveTabId(tabId);
        return;
      }

      void (async () => {
        const canLeave = await leaveHandlerRef.current?.();
        if (canLeave) {
          registerLeaveHandler(null);
          setActiveTabId(tabId);
        }
      })();
    },
    [activeTabId, registerLeaveHandler],
  );

  const tabs = useMemo(() => TABS.map(({ id, labelKey }) => ({ id, label: t(labelKey) })), [t]);
  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  // #878 — per-tab critical configuration state for the side-nav indicators.
  const tabHealth = useSettingsTabHealth(open);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          size="chunky"
          className="flex items-center justify-start gap-2 text-white/60 bg-transparent hover:text-white hover:bg-white/10 transition-colors duration-300"
          aria-label={t("dialog.open")}
        >
          <Settings className="h-5 w-5" />
          <span className="text-xl">{t("dialog.title")}</span>
        </Button>
      </DialogTrigger>

      <DialogContent className="w-[min(800px,72vw)] max-w-none sm:max-w-none h-[85vh] overflow-hidden flex flex-col [&_:is(button:not([role=switch]),select,input:not([type=checkbox]):not([type=radio]))]:min-h-11 [&_button:not([role=switch])]:min-w-11">
        {/* #879: the global "Settings" header was redundant with each panel's own
            title (SettingsPageHeader). It's now visually hidden — kept only for
            Radix Dialog accessibility (aria-labelledby/aria-describedby + screen
            readers). The active tab name makes the accessible title specific. */}
        <DialogHeader className="sr-only">
          <DialogTitle>
            {activeTab ? t("dialog.titleWithTab", { tab: activeTab.label }) : t("dialog.title")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex gap-6 flex-1 min-h-0 overflow-hidden">
          <SettingsNav
            tabs={tabs}
            activeTabId={activeTabId}
            panelId={SETTINGS_PANEL_ID}
            onSelect={attemptTabChange}
            tabHealth={tabHealth}
          />

          <section
            id={SETTINGS_PANEL_ID}
            role="tabpanel"
            className="flex-1 min-w-0 h-full overflow-hidden"
          >
            <ScrollArea className="h-full">
              <div className="pb-4 pr-3">
                {activeTab?.id === "general" && (
                  <GeneralSettingsPanel isActive={open && activeTabId === "general"} />
                )}
                {activeTab?.id === "release" && (
                  <ReleaseChannelSettingsPanel isActive={open && activeTabId === "release"} />
                )}
                {activeTab?.id === "prompts" && (
                  <CustomPromptSettingsPanel
                    isActive={open && activeTabId === "prompts"}
                    registerLeaveHandler={registerLeaveHandler}
                  />
                )}
                {activeTab?.id === "llm" && (
                  <LLMSettingsPanel isActive={open && activeTabId === "llm"} />
                )}
                {activeTab?.id === "mcp" && (
                  <McpSettingsPanel isActive={open && activeTabId === "mcp"} viewMode="detailed" />
                )}
                {activeTab?.id === "videoHost" && (
                  <VideoHostSettingsPanel isActive={open && activeTabId === "videoHost"} />
                )}
                {activeTab?.id === "advanced" && <AdvancedSettingsPanel />}
                {activeTab?.id === "account" && (
                  <AccountSettingsPanel isActive={open && activeTabId === "account"} />
                )}
              </div>
            </ScrollArea>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
