import type { ToolApprovalMode, UserSettings } from "@shared/types/user-settings";
import { toErrorInfo } from "@shared/utils/app-error";
import { Circle, Square, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useShaveManager } from "@/hooks/useShaveManager";
import { useWorkflowNavigation } from "@/hooks/useWorkflowNavigation";
import { i18n } from "@/i18n";
import { UNTITLED_SHAVE_TITLE } from "@/lib/shave-utils";
import { cn } from "@/lib/utils";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";
import { VideoSourceType } from "../../../../backend/types";
import { normalizeYouTubeUrl } from "../../../../backend/utils/youtube-url-utils";
import { useAdvancedSettings } from "../../contexts/AdvancedSettingsContext";
import { useYouTubeAuth } from "../../contexts/YouTubeAuthContext";
import { useScreenRecording } from "../../hooks/useScreenRecording";
import { AuthStatus, ShaveStatus, UploadStatus } from "../../types";
import { Cloud360ProjectDialog } from "../cloud360/Cloud360ProjectDialog";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Kbd } from "../ui/kbd";
import { Label } from "../ui/label";
import { MissingRequirementsDialog } from "./MissingRequirementsDialog";
import { SourcePickerDialog } from "./SourcePickerDialog";
import { useCloud360Mode } from "./useCloud360Mode";
import { useShaveRequirements } from "./useShaveRequirements";
import { VideoPreviewModal } from "./VideoPreviewModal";

interface RecordedVideo {
  blob: Blob;
  filePath: string;
  fileName: string;
}

interface ScreenRecorderProps {
  showButtonOnly?: boolean;
  className?: string;
}

interface RecorderControlState {
  isRecording: boolean;
  isTranscribing: boolean;
  isProcessing: boolean;
  isProcessingUrl: boolean;
  isVideoHostConnected: boolean;
  isCheckingRequirements: boolean;
}

interface RecorderControlAvailability {
  recordDisabled: boolean;
  uploadDisabled: boolean;
  uploadTitle: string;
  recordLabel: string;
}

interface RecordButtonProps {
  controlAvailability: RecorderControlAvailability;
  // Renders the split-button shell (and its "Record"/"Stop" label/layout)
  // whenever the YouTube-URL workflow is enabled.
  showSplitLayout: boolean;
  // Drives which icon (filled record circle vs. filled stop square) the
  // button shows; kept separate from controlAvailability since that type is
  // about availability/disabled state, not raw recording state (issue #641).
  isRecording: boolean;
  onToggleRecording: () => void;
  onUploadClick: () => void;
  className?: string;
}

// Filled record (circle) / stop (square) icon, matching the acceptance
// criteria for issue #641. `aria-hidden` since the button's accessible
// name/label already conveys the meaning via text.
function RecordIcon({ isRecording, className }: { isRecording: boolean; className?: string }) {
  return isRecording ? (
    <Square aria-hidden="true" fill="currentColor" className={className} />
  ) : (
    <Circle aria-hidden="true" fill="currentColor" className={className} />
  );
}

function getRecordLabel(controlState: RecorderControlState, showSplitLayout: boolean) {
  if (controlState.isRecording) {
    return showSplitLayout ? i18n.t("recording:stop") : i18n.t("recording:stopRecording");
  }
  if (controlState.isTranscribing) return i18n.t("recording:transcribing");
  if (controlState.isCheckingRequirements) return i18n.t("recording:requirements.checking");
  return showSplitLayout ? i18n.t("recording:record") : i18n.t("recording:startRecording");
}

function getRecorderControlAvailability(
  controlState: RecorderControlState,
  showSplitLayout: boolean,
): RecorderControlAvailability {
  const recordDisabled =
    controlState.isProcessing ||
    controlState.isTranscribing ||
    controlState.isCheckingRequirements ||
    (!controlState.isRecording && !controlState.isVideoHostConnected);
  const uploadDisabled = recordDisabled || controlState.isRecording;

  let uploadTitle = i18n.t("recording:youtubeUrl.process");
  if (controlState.isRecording) {
    uploadTitle = i18n.t("recording:youtubeUrl.unavailableRecording");
  } else if (!controlState.isVideoHostConnected) {
    uploadTitle = i18n.t("recording:youtubeUrl.unavailableNoHost");
  } else if (recordDisabled) {
    uploadTitle = i18n.t("recording:youtubeUrl.unavailableNow");
  }

  return {
    recordDisabled,
    uploadDisabled,
    uploadTitle,
    recordLabel: getRecordLabel(controlState, showSplitLayout),
  };
}

function RecordButton({
  controlAvailability,
  showSplitLayout,
  isRecording,
  onToggleRecording,
  onUploadClick,
  className = "",
}: RecordButtonProps) {
  const { t } = useTranslation("recording");
  const { recordDisabled, uploadDisabled, uploadTitle, recordLabel } = controlAvailability;
  const uploadDescriptionId = useId();
  const handleUploadClick = useCallback(() => {
    if (uploadDisabled) {
      return;
    }

    onUploadClick();
  }, [onUploadClick, uploadDisabled]);

  if (!showSplitLayout) {
    return (
      <Button
        className={cn(
          "bg-ssw-red text-xl text-ssw-red-foreground hover:bg-ssw-red/90 items-center",
          className,
        )}
        onClick={onToggleRecording}
        size="chunky"
        disabled={recordDisabled}
      >
        <RecordIcon isRecording={isRecording} className="w-5 h-5" />
        {recordLabel}
      </Button>
    );
  }

  return (
    <div className={cn("flex w-full rounded-md overflow-hidden", className)}>
      <Button
        className="flex-1 bg-ssw-red text-xl text-ssw-red-foreground hover:bg-ssw-red/90 items-center justify-start rounded-none rounded-l-md"
        onClick={onToggleRecording}
        size="chunky"
        disabled={recordDisabled}
      >
        <RecordIcon isRecording={isRecording} />
        {recordLabel}
      </Button>
      <div className="w-px bg-ssw-red-foreground/20" />
      {/* Keep the unavailable upload action focusable: native disabled buttons
          leave the tab order, so keyboard and screen-reader users would miss
          the explanatory text this state exists to provide. */}
      <div className="rounded-none rounded-r-md" title={uploadTitle}>
        <Button
          className={cn(
            "bg-ssw-red text-ssw-red-foreground hover:bg-ssw-red/90 rounded-none rounded-r-md px-3",
            uploadDisabled && "opacity-50 cursor-not-allowed",
          )}
          size="chunky"
          onClick={handleUploadClick}
          aria-disabled={uploadDisabled}
          aria-label={t("youtubeUrl.process")}
          aria-describedby={uploadDisabled ? uploadDescriptionId : undefined}
        >
          <Upload className="h-4 w-4" />
        </Button>
        {uploadDisabled && (
          <span id={uploadDescriptionId} className="sr-only">
            {uploadTitle}
          </span>
        )}
      </div>
    </div>
  );
}

export function ScreenRecorder({ showButtonOnly = false, className = "" }: ScreenRecorderProps) {
  const { t } = useTranslation(["recording", "common"]);
  const navigateToWorkflow = useWorkflowNavigation();
  const { authState, setUploadResult, setUploadStatus } = useYouTubeAuth();
  const { isYoutubeUrlWorkflowEnabled } = useAdvancedSettings();
  const { isRecording, isProcessing, start, stop } = useScreenRecording();
  const [isTranscribing, _] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [isProcessingUrl, setIsProcessingUrl] = useState(false);
  const youtubeUrlInputId = useId();
  const [recordHotkey, setRecordHotkey] = useState("");

  const [youtubeDialogOpen, setYoutubeDialogOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [recordedVideo, setRecordedVideo] = useState<RecordedVideo | null>(null);
  const [duration, setDuration] = useState<number>(0);
  const [approvalMode, setApprovalMode] = useState<ToolApprovalMode>("ask");
  const { saveRecording, checkExistingShave } = useShaveManager();
  const { is360Mode, isSignedIn } = useCloud360Mode();
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);

  // In 360 mode the "video host" is Identity Server sign-in (isSignedIn), not the
  // YouTube/video-platform auth used by the standard flow. Feeding this into the
  // shared control-availability model keeps Record enable/disable correct for both
  // modes through one path. Project selection happens *after* Record is clicked
  // (Cloud360ProjectDialog), so it is intentionally not part of this gate.
  const isVideoHostConnected = is360Mode
    ? isSignedIn
    : authState.status === AuthStatus.AUTHENTICATED;
  const requirements = useShaveRequirements(isVideoHostConnected);
  const { startWhenReady } = requirements;
  const controlState = {
    isRecording,
    isTranscribing,
    isProcessing,
    isProcessingUrl,
    isVideoHostConnected,
    isCheckingRequirements: requirements.isChecking,
  } satisfies RecorderControlState;
  // 360 has no YouTube-URL path, so keep a single Record button (no split layout).
  const showYoutubeUrlSplitLayout = !is360Mode && isYoutubeUrlWorkflowEnabled && !isRecording;
  const controlAvailability = getRecorderControlAvailability(
    controlState,
    showYoutubeUrlSplitLayout,
  );

  const handleStopRecording = useCallback(async () => {
    const result = await stop();
    if (result) {
      setRecordedVideo(result);
      setPreviewOpen(true);
      await window.electronAPI.screenRecording.restoreMainWindow();
    }
  }, [stop]);

  const handleDurationLoad = useCallback((calculatedDuration: number) => {
    setDuration(calculatedDuration);
  }, []);

  useEffect(() => {
    const loadHotkey = async () => {
      try {
        const settings = await ipcClient.userSettings.get();
        if (settings.hotkeys.startRecording) {
          setRecordHotkey(settings.hotkeys.startRecording);
        }
        setApprovalMode(settings.toolApprovalMode ?? "ask");
      } catch (error) {
        console.error("Failed to load hotkey settings:", error);
      }
    };
    loadHotkey();

    // Listen for setting changes
    const unsubscribe = window.electronAPI.userSettings.onHotkeyUpdate(
      (hotkeys: UserSettings["hotkeys"]) => {
        if (hotkeys?.startRecording !== undefined) {
          setRecordHotkey(hotkeys.startRecording || "");
        }
      },
    );

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!previewOpen) return;
    ipcClient.userSettings
      .get()
      .then((settings) => setApprovalMode(settings.toolApprovalMode ?? "ask"))
      .catch((error) => console.error("Failed to refresh approval mode:", error));
  }, [previewOpen]);

  const toggleRecording = () => {
    if (isRecording) {
      handleStopRecording();
      return;
    }
    // In 360 mode, pick a project first; confirming opens the source picker.
    if (is360Mode) {
      setProjectDialogOpen(true);
      return;
    }
    void startWhenReady(() => setPickerOpen(true));
  };

  useEffect(() => {
    const cleanup = window.electronAPI.screenRecording.onStopRequest(handleStopRecording);
    return cleanup;
  }, [handleStopRecording]);

  const handleOpenSourcePicker = useCallback(() => {
    if (isRecording) return;
    if (is360Mode) {
      setPickerOpen(true);
      return;
    }
    void startWhenReady(() => setPickerOpen(true));
  }, [isRecording, is360Mode, startWhenReady]);

  useEffect(() => {
    const cleanup = window.electronAPI.screenRecording.onOpenSourcePicker(handleOpenSourcePicker);
    return cleanup;
  }, [handleOpenSourcePicker]);

  useEffect(() => {
    if (!isYoutubeUrlWorkflowEnabled) {
      setYoutubeUrl("");
      setIsProcessingUrl(false);
    }
  }, [isYoutubeUrlWorkflowEnabled]);

  const handleStartRecording = async (
    sourceId: string,
    devices?: { cameraId?: string; microphoneId?: string },
  ) => {
    setPickerOpen(false);
    await start(sourceId, {
      micDeviceId: devices?.microphoneId,
      cameraDeviceId: devices?.cameraId,
    });
  };

  const resetPreview = () => {
    setPreviewOpen(false);
    setRecordedVideo(null);
  };

  const handleRetry = () => {
    resetPreview();
    setPickerOpen(true);
  };

  const handleContinue = async (shaveAutoApprove: boolean) => {
    if (!recordedVideo) return;

    // Validate that duration was loaded
    if (duration === undefined || duration === 0) {
      toast.error(i18n.t("recording:durationNotLoaded"));
      return;
    }

    const { filePath, fileName } = recordedVideo;
    const audioCheck = await window.electronAPI.screenRecording.hasAudio(filePath);
    if (audioCheck?.success && audioCheck.hasAudio === false) {
      toast.error(i18n.t("recording:noAudio"));
      return;
    }

    resetPreview();
    try {
      setUploadStatus(UploadStatus.UPLOADING);
      setUploadResult(null);

      // 360 is self-contained; skip the local shave record and pass duration through.
      if (is360Mode) {
        const result = await window.electronAPI.pipelines.processVideoFile(
          filePath,
          undefined,
          shaveAutoApprove,
          selectedProjectId ?? undefined,
          duration,
        );
        setUploadStatus(result?.success === false ? UploadStatus.ERROR : UploadStatus.IDLE);
        return;
      }

      const result = await saveRecording(
        {
          clientOrigin: "YakShaver Desktop",
          title: UNTITLED_SHAVE_TITLE,
          shaveStatus: ShaveStatus.Pending,
        },
        {
          fileName,
          localPath: filePath,
        },
        {
          type: VideoSourceType.LOCAL_RECORDING,
          durationSeconds: duration,
        },
      );
      const newShave = result.data;
      if (!result.success) {
        toast.error(i18n.t("recording:saveToShavesFailed"), {
          description: i18n.t("recording:saveToShavesFailedDescription"),
        });
      }
      if (!newShave?.id && shaveAutoApprove) {
        toast.warning(i18n.t("recording:autoApproveUnavailable"));
      }
      //Process video even if Shave creation failed, do not block user
      await window.electronAPI.pipelines.processVideoFile(filePath, newShave?.id, shaveAutoApprove);
    } catch (error) {
      setUploadStatus(UploadStatus.ERROR);
      setUploadResult({ success: false, ...toErrorInfo(error) });
      toast.error(i18n.t("recording:processingFailed", { error: formatErrorMessage(error) }));
    }
  };

  const handleYoutubeUrlChange = (event: ChangeEvent<HTMLInputElement>) => {
    setYoutubeUrl(event.target.value);
  };

  const handleProcessYoutubeUrl = async () => {
    if (controlAvailability.uploadDisabled) {
      return;
    }

    const trimmedUrl = youtubeUrl.trim();

    if (!trimmedUrl) {
      toast.error(i18n.t("recording:youtubeUrl.empty"));
      return;
    }

    if (!isValidYouTubeUrl(trimmedUrl)) {
      return;
    }

    setIsProcessingUrl(true);
    setUploadStatus(UploadStatus.UPLOADING);
    setUploadResult(null);

    try {
      let shaveId = await checkExistingShave(trimmedUrl);
      if (shaveId) {
        const resetResult = await ipcClient.shave.updateStatus(shaveId, ShaveStatus.Processing);
        if (!resetResult.success) {
          setUploadStatus(UploadStatus.ERROR);
          setUploadResult({
            success: false,
            ...toErrorInfo(resultError(resetResult, i18n.t("recording:youtubeUrl.prepareFailed"))),
          });
          return;
        }
      } else {
        const result = await saveRecording({
          clientOrigin: "YakShaver Desktop",
          title: UNTITLED_SHAVE_TITLE,
          shaveStatus: ShaveStatus.Pending,
          videoEmbedUrl: normalizeYouTubeUrl(trimmedUrl),
        });
        if (!result.success || !result.data?.id) {
          setUploadStatus(UploadStatus.ERROR);
          setUploadResult({
            success: false,
            ...toErrorInfo(resultError(result, i18n.t("recording:youtubeUrl.createFailed"))),
          });
          return;
        }
        shaveId = result.data.id;
      }

      const processing = window.electronAPI.pipelines.processVideoUrl(trimmedUrl, shaveId);
      navigateToWorkflow({ shaveId });
      await processing;
      setYoutubeUrl("");
    } catch (error) {
      setUploadStatus(UploadStatus.ERROR);
      setUploadResult({ success: false, ...toErrorInfo(error) });
      toast.error(i18n.t("recording:processingFailed", { error: formatErrorMessage(error) }));
    } finally {
      setIsProcessingUrl(false);
    }
  };

  const handleSubmitYoutubeUrl = () => {
    if (controlAvailability.uploadDisabled) {
      return;
    }

    setYoutubeDialogOpen(false);
    void startWhenReady(handleProcessYoutubeUrl);
  };

  const isValidYouTubeUrl = (url: string): boolean => {
    try {
      const { hostname } = new URL(url);
      return (
        hostname === "youtu.be" ||
        hostname === "youtube.com" ||
        hostname === "www.youtube.com" ||
        hostname === "m.youtube.com"
      );
    } catch {
      toast.error(i18n.t("recording:youtubeUrl.invalid"));
      return false;
    }
  };

  return (
    <>
      <section className="flex flex-col gap-4 items-center w-full">
        <div className="flex flex-col items-center gap-1 w-full">
          <RecordButton
            controlAvailability={controlAvailability}
            showSplitLayout={showYoutubeUrlSplitLayout}
            isRecording={isRecording}
            onToggleRecording={toggleRecording}
            onUploadClick={() => setYoutubeDialogOpen(true)}
            className={className}
          />
          {!isRecording && !isTranscribing && recordHotkey && !showButtonOnly && (
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              {t("keyboard")}{" "}
              {recordHotkey.split("+").map((key, index, parts) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: order of keys in a shortcut is stable
                <span key={index} className="flex items-center gap-1">
                  <Kbd>{key}</Kbd>
                  {index < parts.length - 1 && <span aria-hidden="true">+</span>}
                </span>
              ))}
            </p>
          )}
        </div>
        {!is360Mode && !isVideoHostConnected && !showButtonOnly && (
          <p className="text-sm text-muted-foreground text-center">{t("connectVideoPlatform")}</p>
        )}
        <SourcePickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onSelect={handleStartRecording}
        />
      </section>

      <Dialog open={youtubeDialogOpen} onOpenChange={setYoutubeDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("youtubeUrl.title")}</DialogTitle>
            <DialogDescription>{t("youtubeUrl.description")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor={youtubeUrlInputId}>{t("youtubeUrl.label")}</Label>
            <Input
              id={youtubeUrlInputId}
              type="url"
              placeholder="https://www.youtube.com/watch?v=..."
              value={youtubeUrl}
              onChange={handleYoutubeUrlChange}
            />
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setYoutubeDialogOpen(false)}
              disabled={isProcessingUrl}
            >
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleSubmitYoutubeUrl}
              disabled={!youtubeUrl.trim() || isProcessingUrl || controlAvailability.uploadDisabled}
            >
              {isProcessingUrl ? t("youtubeUrl.processing") : t("youtubeUrl.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MissingRequirementsDialog
        missing={requirements.missing}
        isChecking={requirements.isChecking}
        onCheckAgain={requirements.checkAgain}
        onClose={requirements.dismiss}
      />

      <Cloud360ProjectDialog
        open={projectDialogOpen}
        onOpenChange={setProjectDialogOpen}
        onConfirm={(projectId) => {
          setSelectedProjectId(projectId);
          setPickerOpen(true);
        }}
      />

      {recordedVideo && (
        <VideoPreviewModal
          open={previewOpen}
          videoBlob={recordedVideo.blob}
          videoFilePath={recordedVideo.filePath}
          approvalMode={approvalMode}
          is360Mode={is360Mode}
          onClose={resetPreview}
          onRetry={handleRetry}
          onContinue={handleContinue}
          onDurationLoad={handleDurationLoad}
        />
      )}
    </>
  );
}
