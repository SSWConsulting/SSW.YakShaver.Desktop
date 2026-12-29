import { ipcMain } from "electron";
import { getMainWindow } from "../index";
import { FFmpegService } from "../services/ffmpeg/ffmpeg-service";
import { CameraWindow } from "../services/recording/camera-window";
import { RecordingControlBarWindow } from "../services/recording/control-bar-window";
import { CountdownWindow } from "../services/recording/countdown-window";
import { RecordingService } from "../services/recording/recording-service";
import { ScreenFrameWindow } from "../services/recording/screen-frame-window";
import { formatAndReportError, formatErrorMessage } from "../utils/error-utils";
import { IPC_CHANNELS } from "./channels";
import { withErrorCode } from "./coded-handler";

export class ScreenRecordingIPCHandlers {
  private service = RecordingService.getInstance();
  private controlBar = RecordingControlBarWindow.getInstance();
  private cameraWindow = CameraWindow.getInstance();
  private countdownWindow = CountdownWindow.getInstance();
  private screenFrameWindow = ScreenFrameWindow.getInstance();
  private ffmpegService = FFmpegService.getInstance();

  constructor() {
    const handlers = {
      [IPC_CHANNELS.START_SCREEN_RECORDING]: (_: unknown, sourceId?: string) =>
        this.service.handleStartRecording(sourceId),
      [IPC_CHANNELS.START_RECORDING_TIMER]: () => this.service.startRecordingTimer(),
      [IPC_CHANNELS.STOP_SCREEN_RECORDING]: (_: unknown, videoData: Uint8Array) =>
        this.service.handleStopRecording(videoData),
      [IPC_CHANNELS.LIST_SCREEN_SOURCES]: withErrorCode(() => this.service.listSources()),
      [IPC_CHANNELS.HIGHLIGHT_SCREEN_SOURCE_SELECTION]: async (
        _: unknown,
        sourceId?: string | null,
      ) => await this.showScreenFrame(sourceId),
      [IPC_CHANNELS.CLEANUP_TEMP_FILE]: (_: unknown, filePath: string) =>
        this.service.cleanupTempFile(filePath),
      [IPC_CHANNELS.GET_RECORDING_TIME]: () => this.controlBar.getCurrentTime(),
      [IPC_CHANNELS.SHOW_CONTROL_BAR]: (_: unknown, cameraDeviceId?: string) =>
        this.showControlBarWithCamera(cameraDeviceId),
      [IPC_CHANNELS.HIDE_CONTROL_BAR]: () => this.hideControlBarAndCamera(),
      [IPC_CHANNELS.STOP_RECORDING_FROM_CONTROL_BAR]: () => this.stopRecordingFromControlBar(),
      [IPC_CHANNELS.MINIMIZE_MAIN_WINDOW]: () => this.minimizeMainWindow(),
      [IPC_CHANNELS.RESTORE_MAIN_WINDOW]: () => this.restoreMainWindow(),
      [IPC_CHANNELS.CHECK_VIDEO_HAS_AUDIO]: async (_: unknown, filePath: string) => {
        try {
          const hasAudio = await this.ffmpegService.hasAudibleAudio(filePath);
          return { success: true, hasAudio };
        } catch (error) {
          return { success: false, error: formatAndReportError(error, "check_video_audio") };
        }
      },
    };

    for (const [channel, handler] of Object.entries(handlers)) {
      ipcMain.handle(channel, handler);
    }
  }

  private minimizeMainWindow() {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isMinimized()) {
      mainWindow.minimize();
    }
    return { success: true };
  }

  private restoreMainWindow() {
    const mainWindow = getMainWindow();
    if (mainWindow?.isMinimized()) {
      mainWindow.restore();
    }
    return { success: true };
  }

  private async showScreenFrame(displayId?: string | null) {
    try {
      if (displayId) await this.screenFrameWindow.show(displayId);

      return { success: true };
    } catch (error) {
      return { success: false, error: formatErrorMessage(error) };
    }
  }

  private async showControlBarWithCamera(cameraDeviceId?: string) {
    const displayId = this.service.getCurrentRecordingDisplayId();

    if (cameraDeviceId && displayId) {
      await this.cameraWindow.show(displayId, cameraDeviceId);
    }

    await this.countdownWindow.show(displayId);

    await this.controlBar.showForRecording(displayId);

    return { success: true };
  }

  private hideControlBarAndCamera() {
    this.cameraWindow.hide();
    this.controlBar.hideWithSuccess();
    // The screen frame overlay is shown during source selection/recording but is not torn down
    // by the control-bar stop path. Destroy it here so it doesn't linger after recording stops
    // (otherwise an empty frame overlay remains on-screen until the app quits).
    this.screenFrameWindow.hide();
    return { success: true };
  }

  private async stopRecordingFromControlBar() {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send("stop-recording-request");
    }

    this.screenFrameWindow.hide();

    setTimeout(() => {
      this.cameraWindow.hide();
      this.controlBar.hide();
    }, 100);

    return { success: true };
  }
}
