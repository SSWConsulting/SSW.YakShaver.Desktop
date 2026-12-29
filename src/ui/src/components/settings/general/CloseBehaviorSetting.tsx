import type { CloseBehavior } from "@shared/types/user-settings";
import { DEFAULT_USER_SETTINGS } from "@shared/types/user-settings";
import { X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";
import { SettingsSection } from "../SettingsSection";

interface CloseBehaviorSettingProps {
  isActive: boolean;
}

const CLOSE_BEHAVIORS: readonly CloseBehavior[] = ["minimize-to-tray", "quit"];

export function CloseBehaviorSetting({ isActive }: CloseBehaviorSettingProps) {
  const { t } = useTranslation("settings");
  const [currentBehavior, setCurrentBehavior] = useState<CloseBehavior>(
    DEFAULT_USER_SETTINGS.closeBehavior,
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [pendingBehavior, setPendingBehavior] = useState<CloseBehavior | null>(null);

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
          setCurrentBehavior(current.closeBehavior);
        }
      } catch (error) {
        console.error("Failed to load close behavior setting", error);
        toast.error(
          i18n.t("settings:closeBehavior.loadFailed", { error: formatErrorMessage(error) }),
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

  const handleBehaviorSelect = useCallback(
    async (behavior: CloseBehavior) => {
      if (behavior === currentBehavior) {
        return;
      }

      setPendingBehavior(behavior);
      try {
        const result = await ipcClient.userSettings.update({ closeBehavior: behavior });
        if (!result.success) {
          throw resultError(result, i18n.t("settings:closeBehavior.updateFailedNoReason"));
        }

        setCurrentBehavior(behavior);
        toast.success(
          i18n.t("settings:closeBehavior.updated", {
            behavior: i18n.t(`settings:closeBehavior.${behavior}.title`),
          }),
        );
      } catch (error) {
        console.error("Failed to update close behavior", error);
        toast.error(
          i18n.t("settings:closeBehavior.updateFailed", { error: formatErrorMessage(error) }),
        );
      } finally {
        setPendingBehavior(null);
      }
    },
    [currentBehavior],
  );

  return (
    <SettingsSection
      title={
        <>
          <X className="h-4 w-4" />
          {t("closeBehavior.title")}
        </>
      }
      description={t("closeBehavior.description")}
    >
      <div className="grid gap-2 md:grid-cols-2">
        {CLOSE_BEHAVIORS.map((option) => {
          const isSelected = option === currentBehavior;
          const isDisabled = isLoading || pendingBehavior !== null;
          return (
            <button
              key={option}
              type="button"
              onClick={() => void handleBehaviorSelect(option)}
              disabled={isDisabled}
              aria-pressed={isSelected}
              className={cn(
                "flex h-full flex-col gap-1.5 rounded-md border px-3 py-2 text-left transition-colors",
                "disabled:cursor-not-allowed disabled:opacity-60",
                isSelected && "border-white/50 bg-white/10",
                !isSelected && "border-white/10 hover:border-white/30 hover:bg-white/5",
              )}
            >
              <span className="text-sm font-medium">{t(`closeBehavior.${option}.title`)}</span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                {t(`closeBehavior.${option}.description`)}
              </span>
            </button>
          );
        })}
      </div>
    </SettingsSection>
  );
}
