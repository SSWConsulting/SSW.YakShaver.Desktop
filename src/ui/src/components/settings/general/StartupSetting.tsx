import { Power } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";
import { SettingsSection } from "../SettingsSection";

interface StartupSettingProps {
  isActive: boolean;
}

export function StartupSetting({ isActive }: StartupSettingProps) {
  const { t } = useTranslation("settings");
  const inputId = useId();
  const [enabled, setEnabled] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);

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
          setEnabled(current.openAtLogin);
        }
      } catch (error) {
        console.error("Failed to load startup setting", error);
        toast.error(i18n.t("settings:startup.loadFailed", { error: formatErrorMessage(error) }));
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

  const handleToggle = useCallback(async (checked: boolean) => {
    setIsSaving(true);
    try {
      const result = await ipcClient.userSettings.update({ openAtLogin: checked });
      if (!result.success) {
        throw resultError(result, i18n.t("settings:startup.updateFailedNoReason"));
      }

      setEnabled(checked);
      toast.success(
        checked ? i18n.t("settings:startup.enabled") : i18n.t("settings:startup.disabled"),
      );
    } catch (error) {
      console.error("Failed to update startup setting", error);
      toast.error(i18n.t("settings:startup.updateFailed", { error: formatErrorMessage(error) }));
    } finally {
      setIsSaving(false);
    }
  }, []);

  return (
    <SettingsSection
      title={
        <>
          <Power className="h-4 w-4" />
          {t("startup.title")}
        </>
      }
      contentClassName="flex items-center justify-between gap-4"
    >
      <Label htmlFor={inputId} className="cursor-pointer text-sm font-medium">
        {t("startup.label")}
      </Label>
      <Switch
        id={inputId}
        checked={enabled}
        onCheckedChange={(checked) => void handleToggle(checked)}
        disabled={isLoading || isSaving}
      />
    </SettingsSection>
  );
}
