import type { TelemetrySettings } from "@shared/types/telemetry";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";

interface UseTelemetryConsentReturn {
  settings: TelemetrySettings | null;
  isLoading: boolean;
  hasMadeDecision: boolean;
  isEnabled: boolean;
  updateSettings: (settings: Partial<TelemetrySettings>) => Promise<void>;
  grantConsent: () => Promise<void>;
  denyConsent: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

export function useTelemetryConsent(): UseTelemetryConsentReturn {
  const [settings, setSettings] = useState<TelemetrySettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasMadeDecision, setHasMadeDecision] = useState(false);
  const [isEnabled, setIsEnabled] = useState(false);

  const refreshSettings = useCallback(async () => {
    try {
      setIsLoading(true);
      const result = await ipcClient.telemetry.getSettings();

      if (result.success && result.data) {
        setSettings(result.data);
        setHasMadeDecision(result.data.consentStatus !== "pending");
        setIsEnabled(result.data.consentStatus === "granted");
      } else {
        toast.error(i18n.t("settings:telemetry.loadFailed"));
      }
    } catch (error) {
      toast.error(
        i18n.t("settings:telemetry.loadFailedWithReason", { error: formatErrorMessage(error) }),
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const updateSettings = useCallback(async (newSettings: Partial<TelemetrySettings>) => {
    try {
      setIsLoading(true);
      const result = await ipcClient.telemetry.updateSettings(newSettings);

      if (result.success && result.data) {
        setSettings(result.data);
        setHasMadeDecision(result.data.consentStatus !== "pending");
        setIsEnabled(result.data.consentStatus === "granted");
        toast.success(i18n.t("settings:telemetry.updated"));
      } else {
        toast.error(i18n.t("settings:telemetry.updateFailed"));
      }
    } catch (error) {
      toast.error(
        i18n.t("settings:telemetry.updateFailedWithReason", { error: formatErrorMessage(error) }),
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const grantConsent = useCallback(async () => {
    try {
      setIsLoading(true);
      const userId = settings?.userId ?? crypto.randomUUID();

      const result = await ipcClient.telemetry.requestConsent({
        granted: true,
        userId,
      });

      if (result.success) {
        await refreshSettings();
        toast.success(i18n.t("settings:telemetry.enabled"));
      } else {
        toast.error(i18n.t("settings:telemetry.consentFailed"));
      }
    } catch (error) {
      toast.error(
        i18n.t("settings:telemetry.consentFailedWithReason", { error: formatErrorMessage(error) }),
      );
    } finally {
      setIsLoading(false);
    }
  }, [settings?.userId, refreshSettings]);

  const denyConsent = useCallback(async () => {
    try {
      setIsLoading(true);
      const result = await ipcClient.telemetry.requestConsent({
        granted: false,
      });

      if (result.success) {
        await refreshSettings();
        toast.success(i18n.t("settings:telemetry.disabled"));
      } else {
        toast.error(i18n.t("settings:telemetry.preferenceFailed"));
      }
    } catch (error) {
      toast.error(
        i18n.t("settings:telemetry.preferenceFailedWithReason", {
          error: formatErrorMessage(error),
        }),
      );
    } finally {
      setIsLoading(false);
    }
  }, [refreshSettings]);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  return {
    settings,
    isLoading,
    hasMadeDecision,
    isEnabled,
    updateSettings,
    grantConsent,
    denyConsent,
    refreshSettings,
  };
}
