import { useEffect, useState } from "react";
import { toast } from "sonner";
import { TelemetryConsentDialog } from "@/components/settings/telemetry";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";

interface TelemetryConsentInitializerProps {
  children: React.ReactNode;
}

export function TelemetryConsentInitializer({ children }: TelemetryConsentInitializerProps) {
  const [showConsentDialog, setShowConsentDialog] = useState(false);
  const [isChecking, setIsChecking] = useState(true);

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const checkConsentStatus = async () => {
      try {
        const result = await ipcClient.telemetry.getConsentStatus();

        if (result.success && result.data) {
          const { hasMadeDecision } = result.data;

          if (!hasMadeDecision) {
            timeoutId = setTimeout(() => {
              setShowConsentDialog(true);
            }, 2000);
          }
        }
      } catch (error) {
        console.error("Failed to check telemetry consent status:", error);
      } finally {
        setIsChecking(false);
      }
    };

    checkConsentStatus();
    return () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, []);

  const handleAcceptConsent = async (options: {
    allowErrorReporting: boolean;
    allowWorkflowTracking: boolean;
    allowUsageMetrics: boolean;
  }) => {
    try {
      const userId = crypto.randomUUID();

      const consentResult = await ipcClient.telemetry.requestConsent({
        granted: true,
        userId,
      });

      if (consentResult.success) {
        const settingsResult = await ipcClient.telemetry.updateSettings({
          allowErrorReporting: options.allowErrorReporting,
          allowWorkflowTracking: options.allowWorkflowTracking,
          allowUsageMetrics: options.allowUsageMetrics,
        });

        if (settingsResult.success) {
          toast.success(i18n.t("settings:telemetry.enabled"));
        }
      }
    } catch (error) {
      toast.error(
        i18n.t("settings:telemetry.consentFailedWithReason", { error: formatErrorMessage(error) }),
      );
    } finally {
      setShowConsentDialog(false);
    }
  };

  const handleDeclineConsent = async () => {
    try {
      await ipcClient.telemetry.requestConsent({ granted: false });
      toast.success(i18n.t("settings:telemetry.disabled"));
    } catch (error) {
      toast.error(
        i18n.t("settings:telemetry.preferenceFailedWithReason", {
          error: formatErrorMessage(error),
        }),
      );
    } finally {
      setShowConsentDialog(false);
    }
  };

  if (isChecking) {
    return <>{children}</>;
  }

  return (
    <>
      {children}
      <TelemetryConsentDialog
        open={showConsentDialog}
        onOpenChange={setShowConsentDialog}
        onAccept={handleAcceptConsent}
        onDecline={handleDeclineConsent}
      />
    </>
  );
}
