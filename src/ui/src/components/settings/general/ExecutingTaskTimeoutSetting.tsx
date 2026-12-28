import {
  DEFAULT_USER_SETTINGS,
  MAX_EXECUTING_TASK_TIMEOUT_MS,
  MIN_EXECUTING_TASK_TIMEOUT_MS,
} from "@shared/types/user-settings";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";
import { SettingsSection } from "../SettingsSection";

interface ExecutingTaskTimeoutSettingProps {
  isActive: boolean;
}

const MIN_MINUTES = Math.ceil(MIN_EXECUTING_TASK_TIMEOUT_MS / 60_000) || 1;
const MAX_MINUTES = Math.floor(MAX_EXECUTING_TASK_TIMEOUT_MS / 60_000);

/**
 * Lets the user tune how long the Executing Task stage (the MCP/AI agent loop) can run before
 * it's treated as stuck and failed with a timeout — the fix for #698, where a hung loop (e.g.
 * repeatedly retrying a tool/resource that doesn't exist) could previously run for 30+ minutes
 * with no error and no way to retry.
 */
export function ExecutingTaskTimeoutSetting({ isActive }: ExecutingTaskTimeoutSettingProps) {
  const { t } = useTranslation("settings");
  const [minutes, setMinutes] = useState<number>(
    Math.round(DEFAULT_USER_SETTINGS.executingTaskTimeoutMs / 60_000),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isActive) return;

    let cancelled = false;
    (async () => {
      setIsLoading(true);
      try {
        const current = await ipcClient.userSettings.get();
        if (!cancelled) {
          setMinutes(Math.round(current.executingTaskTimeoutMs / 60_000));
        }
      } catch (error) {
        console.error("Failed to load Executing Task timeout setting", error);
        toast.error(
          i18n.t("settings:taskTimeout.loadFailed", { error: formatErrorMessage(error) }),
        );
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isActive]);

  const commitMinutes = async (rawMinutes: number) => {
    // Guard against a cleared/non-numeric input: Number("") is 0 (clamps fine), but
    // Number("abc") is NaN, which would otherwise propagate through Math.round/max/min (every
    // comparison against NaN is false) and leave the input showing "NaN" until reload.
    const safeMinutes = Number.isNaN(rawMinutes) ? minutes : rawMinutes;
    const clampedMinutes = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(safeMinutes)));
    setMinutes(clampedMinutes);

    setIsSaving(true);
    try {
      const result = await ipcClient.userSettings.update({
        executingTaskTimeoutMs: clampedMinutes * 60_000,
      });
      if (!result.success) {
        throw resultError(result, i18n.t("settings:taskTimeout.updateFailedNoReason"));
      }
    } catch (error) {
      console.error("Failed to update Executing Task timeout setting", error);
      toast.error(
        i18n.t("settings:taskTimeout.updateFailed", { error: formatErrorMessage(error) }),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsSection
      title={t("taskTimeout.title")}
      description={t("taskTimeout.description")}
      contentClassName="flex items-center gap-3"
    >
      <input
        type="number"
        min={MIN_MINUTES}
        max={MAX_MINUTES}
        step={1}
        value={minutes}
        disabled={isLoading || isSaving}
        onChange={(e) => setMinutes(Number(e.target.value))}
        onBlur={(e) => void commitMinutes(Number(e.target.value))}
        className="h-9 w-20 rounded-md border border-white/15 bg-black/20 px-2 text-sm text-white/90 disabled:opacity-60"
        aria-label={t("taskTimeout.inputLabel")}
      />
      <span className="text-sm text-muted-foreground">{t("taskTimeout.minutes")}</span>
    </SettingsSection>
  );
}
