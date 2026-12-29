import { AppError } from "@shared/utils/app-error";
import { Camera } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { CAMERA_ONLY_SOURCE_ID } from "../../constants/recording";
import { useMicrophoneLevel } from "../../hooks/useMicrophoneLevel";
import { ipcClient } from "../../services/ipc-client";
import type { ScreenSource } from "../../types";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { MacScreenRecordingPermissionDialog } from "./MacScreenRecordingPermissionDialog";
import { MicrophoneLevelMeter } from "./MicrophoneLevelMeter";

type SourcePickerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (sourceId: string, devices: { cameraId?: string; microphoneId?: string }) => void;
};

export function SourcePickerDialog({ open, onOpenChange, onSelect }: SourcePickerDialogProps) {
  const { t } = useTranslation(["recording", "common"]);
  const [loading, setLoading] = useState(false);
  const [sources, setSources] = useState<ScreenSource[]>([]);
  const [showPermissionDialog, setShowPermissionDialog] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [microphoneDevices, setMicrophoneDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | undefined>(undefined);
  const [selectedMicrophoneId, setSelectedMicrophoneId] = useState<string | undefined>(undefined);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const cameraPreviewRef = useRef<HTMLVideoElement | null>(null);
  const cameraPreviewStreamRef = useRef<MediaStream | null>(null);
  const stopCameraPreviewStream = useCallback(() => {
    const stream = cameraPreviewStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        track.stop();
      });
      cameraPreviewStreamRef.current = null;
    }
    if (cameraPreviewRef.current) {
      cameraPreviewRef.current.srcObject = null;
    }
  }, []);
  const [devicesReady, setDevicesReady] = useState(false);
  const micLevel = useMicrophoneLevel(open ? selectedMicrophoneId : undefined);
  const NO_CAMERA_VALUE = "__none__";
  const LAST_CAMERA_KEY = "yakshaver.lastCameraDeviceId";
  const LAST_MICROPHONE_KEY = "yakshaver.lastMicDeviceId";
  const NO_DEVICE_STORAGE_VALUE = "none";

  const fetchSources = useCallback(async () => {
    setLoading(true);
    try {
      const list = await ipcClient.screenRecording.listSources();
      setSources(list);
    } catch (e: unknown) {
      if (e instanceof AppError && e.code === "recording.permissionDenied") {
        setShowPermissionDialog(true);
      } else {
        toast.error(i18n.t("recording:source.fetchFailed"));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchDevices = useCallback(async () => {
    try {
      // Use a “test stream” to trigger permission prompt if not already granted
      let permissionStream: MediaStream | null = null;
      try {
        permissionStream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      } catch (permissionError) {
        if (permissionError instanceof DOMException && permissionError.name === "NotAllowedError") {
          toast.error(i18n.t("recording:source.devicePermission"));
        }
      } finally {
        if (permissionStream) {
          permissionStream.getTracks().forEach((track) => {
            track.stop();
          });
        }
      }

      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === "videoinput");
      const mics = devices.filter((d) => d.kind === "audioinput");
      setCameraDevices(cams);
      setMicrophoneDevices(mics);
      const lastCam = localStorage.getItem(LAST_CAMERA_KEY) || undefined;
      const lastMic = localStorage.getItem(LAST_MICROPHONE_KEY) || undefined;
      if (lastCam === NO_DEVICE_STORAGE_VALUE) {
        setSelectedCameraId(undefined);
      } else {
        setSelectedCameraId(
          cams.find((c) => c.deviceId === lastCam)?.deviceId || cams[0]?.deviceId,
        );
      }
      setSelectedMicrophoneId(
        mics.find((m) => m.deviceId === lastMic)?.deviceId || mics[0]?.deviceId,
      );
      setDevicesReady(true);
    } catch {
      setCameraDevices([]);
      setMicrophoneDevices([]);
      setDevicesReady(true);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void fetchSources();
      void fetchDevices();

      const handleDeviceChange = () => {
        void fetchDevices();
      };

      navigator.mediaDevices.addEventListener("devicechange", handleDeviceChange);

      return () => {
        navigator.mediaDevices.removeEventListener("devicechange", handleDeviceChange);
      };
    }

    setSources([]);
    setLoading(false);
    setCameraDevices([]);
    setMicrophoneDevices([]);
    setSelectedSourceId(null);
    setDevicesReady(false);
    stopCameraPreviewStream();
  }, [open, fetchSources, fetchDevices, stopCameraPreviewStream]);

  useEffect(() => {
    const startPreview = async () => {
      if (!open || !devicesReady) return;
      if (!selectedCameraId || !cameraPreviewRef.current) {
        stopCameraPreviewStream();
        return;
      }
      stopCameraPreviewStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: selectedCameraId } },
          audio: false,
        });
        cameraPreviewStreamRef.current = stream;
        const cameraPreviewVideo = cameraPreviewRef.current;
        if (!cameraPreviewVideo) return;
        cameraPreviewVideo.muted = true;
        cameraPreviewVideo.playsInline = true;
        await new Promise<void>((resolve) => {
          const handler = () => {
            cameraPreviewVideo.removeEventListener("loadedmetadata", handler);
            resolve();
          };
          cameraPreviewVideo.addEventListener("loadedmetadata", handler);
          cameraPreviewVideo.srcObject = stream;
        });
        await cameraPreviewVideo.play().catch(() => {});
      } catch {
        stopCameraPreviewStream();
      }
    };
    void startPreview();
  }, [open, selectedCameraId, devicesReady, stopCameraPreviewStream]);

  const screens = useMemo(() => sources.filter((s) => s.type === "screen"), [sources]);
  const canConfirm =
    selectedSourceId === CAMERA_ONLY_SOURCE_ID
      ? Boolean(selectedCameraId)
      : sources.some((source) => source.id === selectedSourceId);

  useEffect(() => {
    const highlightSource = async (id: string | null) => {
      await window.electronAPI.screenRecording.highlightSourceSelection(id);
    };
    void highlightSource(selectedSourceId);
    return () => {
      highlightSource(null);
    };
  }, [selectedSourceId]);

  const handleCancel = async () => {
    onOpenChange(false);
    setSelectedSourceId(null);
    await window.electronAPI.screenRecording.highlightSourceSelection("close");
  };
  const handleConfirm = async () => {
    if (!selectedSourceId) return;
    if (selectedSourceId === CAMERA_ONLY_SOURCE_ID) {
      await window.electronAPI.screenRecording.minimizeMainWindow();
      onSelect(CAMERA_ONLY_SOURCE_ID, {
        cameraId: selectedCameraId,
        microphoneId: selectedMicrophoneId,
      });
      return;
    }
    const selectedSource = sources.find((source) => source.id === selectedSourceId);
    if (selectedSource && !selectedSource.isMainWindow) {
      await window.electronAPI.screenRecording.minimizeMainWindow();
    }

    onSelect(selectedSourceId, {
      cameraId: selectedCameraId,
      microphoneId: selectedMicrophoneId,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl p-4 flex flex-col min-h-[500px] max-h-[85vh]">
        <DialogHeader>
          <DialogTitle>{t("source.title")}</DialogTitle>
          <DialogDescription>{t("source.description")}</DialogDescription>
        </DialogHeader>

        <MacScreenRecordingPermissionDialog
          open={showPermissionDialog}
          onOpenChange={setShowPermissionDialog}
        />

        <div className="flex-1 min-h-[350px] overflow-auto space-y-6 p-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-neutral-400">
                {t("source.camera")}
              </span>
              <Select
                value={selectedCameraId ?? NO_CAMERA_VALUE}
                onValueChange={(value) => {
                  if (value === NO_CAMERA_VALUE) {
                    setSelectedCameraId(undefined);
                    localStorage.setItem(LAST_CAMERA_KEY, NO_DEVICE_STORAGE_VALUE);
                  } else {
                    setSelectedCameraId(value || undefined);
                    if (value) localStorage.setItem(LAST_CAMERA_KEY, value);
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("source.selectCamera")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_CAMERA_VALUE}>{t("source.noCamera")}</SelectItem>
                  {cameraDevices.map((d) => (
                    <SelectItem key={d.deviceId} value={d.deviceId}>
                      {d.label || d.deviceId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-neutral-400">
                {t("source.microphone")}
              </span>
              <Select
                value={selectedMicrophoneId ?? ""}
                onValueChange={(v) => {
                  setSelectedMicrophoneId(v || undefined);
                  if (v) localStorage.setItem(LAST_MICROPHONE_KEY, v);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("source.selectMicrophone")} />
                </SelectTrigger>
                <SelectContent>
                  {microphoneDevices.map((d) => (
                    <SelectItem key={d.deviceId} value={d.deviceId}>
                      {d.label || d.deviceId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {selectedCameraId && (
            <div className="rounded-md overflow-hidden bg-neutral-800">
              <div className="relative aspect-video w-full">
                <video
                  ref={cameraPreviewRef}
                  className="h-full w-full object-cover"
                  autoPlay
                  playsInline
                  muted
                />
              </div>
              <MicrophoneLevelMeter level={micLevel} className="py-2 px-2" />
            </div>
          )}
          {!selectedCameraId && selectedMicrophoneId && (
            <div className="rounded-md bg-neutral-800 py-2 px-2">
              <MicrophoneLevelMeter level={micLevel} />
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center min-h-[300px]">
              <Spinner className="size-8" />
            </div>
          ) : (
            <>
              {selectedCameraId && (
                <section>
                  <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-400">
                    {t("source.cameraOnly")}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-1 md:grid-cols-2 gap-5">
                    <CameraOnlyTile
                      isSelected={selectedSourceId === CAMERA_ONLY_SOURCE_ID}
                      onClick={() => setSelectedSourceId(CAMERA_ONLY_SOURCE_ID)}
                    />
                  </div>
                </section>
              )}

              <SourceSection
                label={t("source.screens")}
                sources={screens}
                selectedSourceId={selectedSourceId}
                onSelect={setSelectedSourceId}
              />

              {/**
               * As per conversation with Calum, we'll be hiding this feature temporarily
               * See GitHub issue: https://github.com/SSWConsulting/SSW.YakShaver.Desktop/issues/287
               * <SourceSection
               *   label="Windows"
               *   sources={windows}
               *   onSelect={(id) => onSelect(id, { cameraId: selectedCameraId, microphoneId: selectedMicrophoneId })}
               * />
               */}

              {screens.length === 0 && !selectedCameraId && (
                <div className="flex items-center justify-center min-h-[250px] text-sm text-muted-foreground">
                  {t("source.noScreens")}
                </div>
              )}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="secondary" onClick={handleCancel}>
            {t("common:cancel")}
          </Button>
          <Button type="button" onClick={handleConfirm} disabled={!canConfirm}>
            {t("source.start")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SourceSection({
  label,
  sources,
  selectedSourceId,
  onSelect,
}: {
  label: string;
  sources: ScreenSource[];
  selectedSourceId: string | null;
  onSelect: (id: string) => void;
}) {
  if (sources.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-400">{label}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-1 md:grid-cols-2 gap-5">
        {sources.map((src) => (
          <ImageTile
            key={src.id}
            source={src}
            isSelected={selectedSourceId === src.id}
            onClick={() => onSelect(src.id)}
          />
        ))}
      </div>
    </section>
  );
}

function ImageTile({
  source,
  isSelected,
  onClick,
}: {
  source: ScreenSource;
  isSelected: boolean;
  onClick: () => void;
}) {
  const preview = source.thumbnailDataURL ?? source.appIconDataURL;

  return (
    <Button
      variant="ghost"
      onClick={onClick}
      title={source.name}
      className={cn(
        "group relative block aspect-video w-full h-auto overflow-hidden rounded-lg bg-neutral-800 p-0 ring-offset-neutral-900 transition-all hover:ring-2 hover:ring-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 hover:bg-neutral-800",
        isSelected && "ring-2 ring-primary-500",
      )}
    >
      {preview ? (
        <img src={preview} alt={source.name} className="h-full w-full object-cover" />
      ) : (
        <div className="h-full w-full bg-neutral-800" />
      )}
    </Button>
  );
}

function CameraOnlyTile({ isSelected, onClick }: { isSelected: boolean; onClick: () => void }) {
  const { t } = useTranslation("recording");
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      title={t("source.cameraOnlyTooltip")}
      className={cn(
        "group relative block aspect-video w-full h-auto overflow-hidden rounded-lg bg-neutral-800 p-4 ring-offset-neutral-900 transition-all hover:ring-2 hover:ring-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 hover:bg-neutral-800",
        isSelected && "ring-2 ring-primary-500",
      )}
    >
      <div className="h-full w-full flex flex-col items-center justify-center gap-2 text-neutral-400">
        <Camera className="h-12 w-12" />
        <span className="w-full max-w-full text-center text-sm font-medium">
          {t("source.cameraOnlyTitle")}
        </span>
        <span className="w-full max-w-full text-center text-xs text-neutral-500 whitespace-normal wrap-break-word">
          {t("source.cameraOnlyDescription")}
        </span>
      </div>
    </Button>
  );
}
