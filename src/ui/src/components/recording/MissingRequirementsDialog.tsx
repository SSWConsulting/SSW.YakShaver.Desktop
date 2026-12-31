import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { REQUIREMENT_SETTINGS_TAB, type ShaveRequirement } from "./shave-requirements";

interface MissingRequirementsDialogProps {
  missing: ShaveRequirement[];
  isChecking: boolean;
  onCheckAgain: () => void;
  onClose: () => void;
}

export function MissingRequirementsDialog({
  missing,
  isChecking,
  onCheckAgain,
  onClose,
}: MissingRequirementsDialogProps) {
  const { t } = useTranslation(["recording", "common"]);

  const openSettings = (requirement: ShaveRequirement) => {
    onClose();
    window.dispatchEvent(
      new CustomEvent("open-settings-tab", {
        detail: { tabId: REQUIREMENT_SETTINGS_TAB[requirement] },
      }),
    );
  };

  return (
    <Dialog open={missing.length > 0} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("requirements.title")}</DialogTitle>
          <DialogDescription>{t("requirements.description")}</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-3">
          {missing.map((requirement) => (
            <li key={requirement} className="flex items-center justify-between gap-4 text-sm">
              <span>{t(`requirements.items.${requirement}`)}</span>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => openSettings(requirement)}
              >
                {t("requirements.openSettings")}
              </Button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={onCheckAgain} disabled={isChecking}>
            {isChecking ? t("requirements.checking") : t("requirements.checkAgain")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
