import { AlertTriangle } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { resetOnboarding } from "@/components/onboarding/OnboardingWizard";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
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
import { Button, buttonVariants } from "../../ui/button";
import { SettingsSection } from "../SettingsSection";

export function ResetAccountSetting() {
  const { t } = useTranslation(["settings", "common"]);
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const handleResetAccount = useCallback(async () => {
    setIsResetting(true);
    try {
      await ipcClient.llm.clearConfig();

      const servers = await ipcClient.mcp.listServers();
      for (const server of servers) {
        if (!server.builtin && server.id) {
          await ipcClient.mcp.removeServerAsync(server.id);
        }
      }

      await ipcClient.settings.clearCustomPrompts();
      await ipcClient.youtube.disconnect();
      await ipcClient.auth.microsoft.logout();
      await ipcClient.userSettings.update({ toolApprovalMode: "ask" });
      resetOnboarding();

      toast.success(i18n.t("settings:reset.succeeded"));

      setTimeout(async () => {
        try {
          await ipcClient.app.restart();
        } catch (error) {
          console.error("Failed to restart app:", error);
          toast.error(i18n.t("common:restartFailed"));
        }
      }, 1000);

      setIsResetDialogOpen(false);
    } catch (error) {
      console.error("Failed to reset account", error);
      toast.error(i18n.t("settings:reset.failed"));
    } finally {
      setIsResetting(false);
    }
  }, []);

  return (
    <>
      <SettingsSection
        title={
          <span className="flex items-center gap-2 text-danger">
            <AlertTriangle className="h-5 w-5" />
            {t("reset.title")}
          </span>
        }
        description={t("reset.description")}
      >
        {/* #880 AC17: no longer full-width — a single confirmation-gated action doesn't warrant it on desktop. */}
        <Button onClick={() => setIsResetDialogOpen(true)} variant="destructiveOutline">
          {t("reset.button")}
        </Button>
      </SettingsSection>

      <AlertDialog open={isResetDialogOpen} onOpenChange={setIsResetDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("reset.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("reset.confirmIntro")}
              <ul className="list-disc list-inside mt-2 space-y-1">
                <li>{t("reset.youtube")}</li>
                <li>{t("reset.microsoft")}</li>
                <li>{t("reset.mcp")}</li>
                <li>{t("reset.apiKeys")}</li>
                <li>{t("reset.prompts")}</li>
                <li>{t("reset.toolApproval")}</li>
                <li>{t("reset.onboarding")}</li>
              </ul>
              <p className="mt-3 font-semibold">{t("reset.irreversible")}</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isResetting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleResetAccount}
              disabled={isResetting}
              className={buttonVariants({ variant: "destructiveOutline" })}
            >
              {isResetting ? t("reset.inProgress") : t("reset.title")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
