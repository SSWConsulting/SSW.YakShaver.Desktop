import type { ToolApprovalMode } from "@shared/types/user-settings";
import { ArrowRight, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useWorkflowNavigation } from "@/hooks/useWorkflowNavigation";
import { VideoPlayer } from "./VideoPlayer";

interface VideoPreviewModalProps {
  open: boolean;
  videoBlob: Blob;
  videoFilePath: string;
  approvalMode: ToolApprovalMode;
  onClose: () => void;
  onRetry: () => void;
  onContinue: (shaveAutoApprove: boolean) => void;
  onDurationLoad?: (duration: number) => void;
  /** True when the current run uses the YakShaver 360 backend; snapshots the backend for /workflow. */
  is360Mode?: boolean;
}

export function VideoPreviewModal({
  open,
  videoBlob,
  videoFilePath,
  approvalMode,
  onClose,
  onRetry,
  onContinue,
  onDurationLoad,
  is360Mode = false,
}: VideoPreviewModalProps) {
  const { t } = useTranslation(["recording", "common"]);
  const navigateToWorkflow = useWorkflowNavigation();
  const [videoUrl, setVideoUrl] = useState("");
  const [showConfirmExit, setShowConfirmExit] = useState(false);
  const [autoApproveChecked, setAutoApproveChecked] = useState(false);
  const [audioCheck, setAudioCheck] = useState<
    | { status: "idle" }
    | { status: "checking" }
    | { status: "has_audio" }
    | { status: "no_audio" }
    | { status: "error" }
  >({ status: "idle" });

  useEffect(() => {
    if (!videoBlob) return;
    const url = URL.createObjectURL(videoBlob);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [videoBlob]);

  useEffect(() => {
    if (!open) {
      setAudioCheck({ status: "idle" });
      setAutoApproveChecked(false);
      return;
    }

    let cancelled = false;
    const run = async () => {
      setAudioCheck({ status: "checking" });
      const result = await window.electronAPI.screenRecording.hasAudio(videoFilePath);
      if (cancelled) return;

      if (!result?.success) {
        setAudioCheck({ status: "error" });
        return;
      }

      setAudioCheck(result.hasAudio ? { status: "has_audio" } : { status: "no_audio" });
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [open, videoFilePath]);

  const cleanupFile = () => window.electronAPI.screenRecording.cleanupTempFile(videoFilePath);

  const confirmExit = async () => {
    await cleanupFile();
    setShowConfirmExit(false);
    onClose();
  };

  const handleRetry = async () => {
    await cleanupFile();
    onRetry();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={() => setShowConfirmExit(true)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader className="flex flex-row items-center justify-between">
            <DialogTitle className="text-xl">{t("preview.title")}</DialogTitle>
          </DialogHeader>

          {videoUrl && (
            <VideoPlayer
              videoUrl={videoUrl}
              videoBlob={videoBlob}
              onDurationLoad={onDurationLoad}
            />
          )}

          {audioCheck.status === "checking" && (
            <p className="text-sm text-muted-foreground">{t("preview.checkingAudio")}</p>
          )}
          {audioCheck.status === "no_audio" && (
            <div className="rounded-md border border-ssw-red/30 bg-ssw-red/10 px-3 py-2 text-sm text-ssw-red-foreground">
              {t("noAudio")}
            </div>
          )}

          <DialogFooter className="flex-col items-start gap-3 sm:flex-col">
            {/* 360 always auto-executes, so hide the checkbox instead of showing a dead gate. */}
            {approvalMode !== "yolo" && !is360Mode && (
              // min-h-11 gives the row a 44px-tall click target (WCAG 2.5.5);
              // the label spans the row via htmlFor so the row is the hit area.
              <div className="flex items-center gap-2 min-h-11">
                <Checkbox
                  id="auto-approve"
                  checked={autoApproveChecked}
                  onCheckedChange={(checked) => setAutoApproveChecked(checked === true)}
                />
                <Label
                  htmlFor="auto-approve"
                  className="text-sm font-normal text-muted-foreground self-stretch flex items-center cursor-pointer"
                >
                  {t("preview.autoApprove")}
                </Label>
              </div>
            )}
            <div className="flex w-full justify-end gap-2">
              <Button variant="outline" onClick={handleRetry}>
                <RotateCcw className="w-4 h-4" />
                {t("preview.reRecord")}
              </Button>
              <Button
                variant="default"
                onClick={() => {
                  navigateToWorkflow(is360Mode ? { state: { backend: "cloud-360" } } : undefined);
                  onContinue(autoApproveChecked);
                }}
                disabled={audioCheck.status === "checking" || audioCheck.status === "no_audio"}
              >
                <ArrowRight className="w-4 h-4" />
                {t("preview.shaveIt")}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={showConfirmExit} onOpenChange={setShowConfirmExit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("preview.exitTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("preview.exitDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmExit}
              className="bg-ssw-red text-ssw-red-foreground hover:bg-ssw-red/90"
            >
              {t("preview.confirmDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
