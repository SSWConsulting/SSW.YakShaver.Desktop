import { useTranslation } from "react-i18next";
import { ipcClient } from "../../services/ipc-client";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

type MacScreenRecordingPermissionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function MacScreenRecordingPermissionDialog({
  open,
  onOpenChange,
}: MacScreenRecordingPermissionDialogProps) {
  const { t } = useTranslation(["recording", "common"]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("permission.title")}</DialogTitle>
          <DialogDescription>{t("permission.description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common:cancel")}
          </Button>
          <Button
            onClick={async () => {
              try {
                await ipcClient.app.openExternal(
                  "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
                );
              } finally {
                onOpenChange(false);
              }
            }}
          >
            {t("permission.openSettings")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
