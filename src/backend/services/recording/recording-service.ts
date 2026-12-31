import EventEmitter from "node:events";
import { unlink, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { desktopCapturer, systemPreferences } from "electron";
import tmp from "tmp";
import { AppError, toErrorInfo } from "../../../shared/utils/app-error";
import { getMainWindow } from "../../index";
import { formatAndReportError } from "../../utils/error-utils";
import type { VideoUploadResult } from "../auth/types";
import { hideEmptyTrackFragments } from "./empty-track-fragments";
import type { ScreenSource, StartRecordingResult, StopRecordingResult } from "./types";

// The picker shows small cards, and each thumbnail crosses IPC as a PNG data URL.
const PICKER_THUMBNAIL_SIZE = { width: 960, height: 540 };
// Skips capturing thumbnails when only the source list is needed.
const NO_THUMBNAIL = { width: 0, height: 0 };

export class RecordingService extends EventEmitter {
  private static instance: RecordingService;
  private tempFiles = new Map<string, tmp.FileResult>();
  private timer: NodeJS.Timeout | null = null;
  private startTime = 0;
  private displayId?: string;

  static getInstance() {
    RecordingService.instance ??= new RecordingService();
    return RecordingService.instance;
  }

  getCurrentRecordingDisplayId() {
    return this.displayId;
  }

  // Live elapsed seconds for the running timer, or null when no timer is
  // active. Used by the control bar's mount handshake so a renderer that
  // subscribes after the timer started can pull the current value instead of
  // relying on a push it may have missed (#870).
  getCurrentElapsedSeconds(): number | null {
    if (!this.timer) return null;
    return Math.floor((Date.now() - this.startTime) / 1000);
  }

  async handleStartRecording(sourceId?: string): Promise<StartRecordingResult> {
    try {
      this.stopTimer();

      const sources = await desktopCapturer.getSources({
        types: ["screen", "window"],
        thumbnailSize: NO_THUMBNAIL,
      });
      if (!sources.length) {
        return { success: false, ...toErrorInfo(new AppError("recording.noSources")) };
      }

      // BUG: it seems like it will always end up with source[0] which is the primary screen which causes the countdown not to have the right size
      const selected =
        sources.find((s) => s.id === sourceId) || sources.find((s) => s.display_id) || sources[0];

      if (!selected) {
        return { success: false, ...toErrorInfo(new AppError("recording.sourceNotFound")) };
      }

      this.displayId = selected.display_id;

      return { success: true, sourceId: selected.id };
    } catch (error) {
      return { success: false, error: formatAndReportError(error, "start_recording") };
    }
  }

  async handleStopRecording(videoData: Uint8Array): Promise<StopRecordingResult> {
    this.stopTimer();
    try {
      if (!videoData?.length) {
        return { success: false, ...toErrorInfo(new AppError("recording.noVideoData")) };
      }

      hideEmptyTrackFragments(videoData);
      const tempFile = tmp.fileSync({ postfix: ".mp4", keep: true });
      await writeFile(tempFile.name, videoData);
      this.tempFiles.set(tempFile.name, tempFile);

      // Extract filename from filepath
      const fileName = basename(tempFile.name);
      return { success: true, filePath: tempFile.name, fileName };
    } catch (error) {
      return { success: false, error: formatAndReportError(error, "stop_recording") };
    }
  }

  triggerTranscription(filePath: string, videoUploadResult: VideoUploadResult) {
    this.emit("recording-saved", filePath, videoUploadResult);
  }

  async cleanupTempFile(filePath: string) {
    const tempFile = this.tempFiles.get(filePath);
    if (tempFile) {
      tempFile.removeCallback();
      this.tempFiles.delete(filePath);
    } else {
      await unlink(filePath).catch(() => {});
    }
  }

  async cleanupAllTempFiles() {
    this.stopTimer();
    await Promise.all([...this.tempFiles.keys()].map((path) => this.cleanupTempFile(path)));
  }

  startRecordingTimer() {
    this.startTimer();
    return { success: true };
  }

  async listSources(): Promise<ScreenSource[]> {
    if (process.platform === "darwin") {
      const status = systemPreferences.getMediaAccessStatus("screen");
      if (status === "denied" || status === "restricted") {
        throw new AppError("recording.permissionDenied");
      }
    }

    // The picker only offers screens while window capture is hidden (#287). Every extra source is
    // captured and then PNG-encoded synchronously on the main process, so don't request windows
    // (or their icons) until the picker shows them again.
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: PICKER_THUMBNAIL_SIZE,
    });

    const mainWindowId = getMainWindow()?.getMediaSourceId();

    return sources.map(({ id, name, display_id, appIcon, thumbnail }) => ({
      id,
      name,
      displayId: display_id,
      appIconDataURL: appIcon?.toDataURL(),
      thumbnailDataURL: thumbnail?.toDataURL(),
      type: display_id ? "screen" : "window",
      isMainWindow: id === mainWindowId,
    }));
  }

  private startTimer() {
    this.startTime = Date.now();
    // #870: emit an immediate 0 so the control bar shows a value right away
    // instead of waiting a full second for the first setInterval tick. Combined
    // with the control bar re-pushing the latest time once its window loads,
    // this stops a late-subscribing renderer (observed on macOS) from being
    // stuck on 00:00.
    this.emit("recording-time-update", 0);
    this.timer = setInterval(() => {
      const time = Math.floor((Date.now() - this.startTime) / 1000);
      this.emit("recording-time-update", time);
    }, 1000);
  }

  private stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.startTime = 0;
    this.displayId = undefined;
  }
}
