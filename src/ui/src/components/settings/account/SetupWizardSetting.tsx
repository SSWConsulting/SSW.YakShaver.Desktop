import { Wand2 } from "lucide-react";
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
import { Button } from "../../ui/button";
import { SettingsSection } from "../SettingsSection";

export function SetupWizardSetting() {
  const { t } = useTranslation(["settings", "common"]);
  const [isWizardDialogOpen, setIsWizardDialogOpen] = useState(false);

  const handleOpenWizardConfirm = useCallback(async () => {
    setIsWizardDialogOpen(false);
    try {
      resetOnboarding();
      toast.success(i18n.t("settings:wizard.restarting"));

      setTimeout(async () => {
        try {
          await ipcClient.app.restart();
        } catch (error) {
          console.error("Failed to restart app:", error);
          toast.error(i18n.t("common:restartFailed"));
        }
      }, 1000);
    } catch (error) {
      console.error("Failed to reset onboarding", error);
      toast.error(i18n.t("settings:wizard.openFailed"));
    }
  }, []);

  return (
    <>
      <SettingsSection
        title={
          <>
            <Wand2 className="h-4 w-4" />
            {t("wizard.title")}
          </>
        }
        description={t("wizard.description")}
      >
        {/* #880 AC17: no longer full-width — a single optional action doesn't warrant it on desktop. */}
        <Button onClick={() => setIsWizardDialogOpen(true)}>{t("wizard.open")}</Button>
      </SettingsSection>

      <AlertDialog open={isWizardDialogOpen} onOpenChange={setIsWizardDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("wizard.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("wizard.confirmRestart")}
              <p className="mt-3 font-semibold">{t("wizard.confirmQuestion")}</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleOpenWizardConfirm}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {t("common:continue")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
