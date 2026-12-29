import type { ToolApprovalMode } from "@shared/types/user-settings";
import { DEFAULT_USER_SETTINGS } from "@shared/types/user-settings";
import { TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";
import { SettingsSection } from "../SettingsSection";

interface ToolApprovalSettingProps {
  isActive: boolean;
}

const MODES: readonly ToolApprovalMode[] = ["ask", "wait", "yolo"];

export function ToolApprovalSetting({ isActive }: ToolApprovalSettingProps) {
  const { t } = useTranslation("settings");
  const [currentMode, setCurrentMode] = useState<ToolApprovalMode>(
    DEFAULT_USER_SETTINGS.toolApprovalMode,
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [pendingMode, setPendingMode] = useState<ToolApprovalMode | null>(null);

  useEffect(() => {
    if (!isActive) {
      return;
    }

    let cancelled = false;
    const loadSettings = async () => {
      setIsLoading(true);
      try {
        const current = await ipcClient.userSettings.get();
        if (!cancelled) {
          setCurrentMode(current.toolApprovalMode);
        }
      } catch (error) {
        console.error("Failed to load tool approval settings", error);
        toast.error(
          i18n.t("settings:toolApproval.loadFailed", { error: formatErrorMessage(error) }),
        );
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [isActive]);

  const handleModeSelect = useCallback(
    async (mode: ToolApprovalMode) => {
      if (mode === currentMode) {
        return;
      }

      setPendingMode(mode);
      try {
        const result = await ipcClient.userSettings.update({ toolApprovalMode: mode });
        if (!result.success) {
          throw resultError(result, i18n.t("settings:toolApproval.updateFailedNoReason"));
        }

        setCurrentMode(mode);
        toast.success(
          i18n.t("settings:toolApproval.enabled", {
            mode: i18n.t(`settings:toolApproval.${mode}.title`),
          }),
        );
      } catch (error) {
        console.error("Failed to update tool approval mode", error);
        toast.error(
          i18n.t("settings:toolApproval.updateFailed", { error: formatErrorMessage(error) }),
        );
      } finally {
        setPendingMode(null);
      }
    },
    [currentMode],
  );

  return (
    <SettingsSection title={t("toolApproval.title")} description={t("toolApproval.description")}>
      <div className="grid gap-2 md:grid-cols-3">
        {MODES.map((mode) => {
          const isSelected = mode === currentMode;
          const isYolo = mode === "yolo";
          const isDisabled = isLoading || (!!pendingMode && pendingMode !== mode);

          return (
            <button
              key={mode}
              type="button"
              onClick={() => void handleModeSelect(mode)}
              disabled={isDisabled}
              aria-pressed={isSelected}
              className={cn(
                "flex h-full flex-col gap-1.5 rounded-md border px-3 py-2 text-left transition-colors",
                "disabled:cursor-not-allowed disabled:opacity-60",
                isSelected && !isYolo && "border-white/50 bg-white/10",
                isSelected && isYolo && "border-red-500/60 bg-red-500/10",
                !isSelected && !isYolo && "border-white/10 hover:border-white/30 hover:bg-white/5",
                !isSelected &&
                  isYolo &&
                  "border-red-500/30 hover:border-red-500/50 hover:bg-red-500/5",
              )}
            >
              <span className="flex items-center gap-2">
                <span className={cn("text-sm font-medium", isYolo && "text-red-400")}>
                  {t(`toolApproval.${mode}.title`)}
                </span>
                {isYolo && <TriangleAlert className="h-4 w-4 text-red-400" />}
              </span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                {t(`toolApproval.${mode}.description`)}
              </span>
            </button>
          );
        })}
      </div>
    </SettingsSection>
  );
}
