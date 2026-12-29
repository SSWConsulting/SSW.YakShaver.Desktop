import { join } from "node:path";
import { type BrowserWindow, ipcMain, screen } from "electron";
import { createGuardedBrowserWindow } from "../../utils/devtools-guard";
import { mainI18n } from "../i18n/main-i18n";

const WINDOW_SIZE = { width: 400, height: 225 }; // 16:9 aspect ratio
const MARGIN = 20;
const SNAP_MARGIN = 10;

export class CameraWindow {
  private static instance: CameraWindow;
  private window: BrowserWindow | null = null;
  private isDev = false;
  private targetDisplayId: string | undefined;

  static getInstance() {
    CameraWindow.instance ??= new CameraWindow();
    return CameraWindow.instance;
  }

  initialize(isDev: boolean): void {
    this.isDev = isDev;
  }

  async show(displayId: string | undefined, cameraDeviceId: string): Promise<void> {
    if (this.window) {
      this.window.destroy();
    }

    this.targetDisplayId = displayId;
    const { x, y } = this.getPosition(displayId);
    const texts = {
      unavailableText: mainI18n.t("recording:cameraWindow.unavailable"),
      deniedText: mainI18n.t("recording:cameraWindow.denied"),
    };
    const url = this.isDev
      ? `http://localhost:3000/camera.html?${new URLSearchParams({ deviceId: cameraDeviceId, ...texts })}`
      : join(process.resourcesPath, "app.asar.unpacked/src/ui/dist/camera.html");

    this.window = createGuardedBrowserWindow({
      ...WINDOW_SIZE,
      x,
      y,
      frame: false,
      transparent: true,
      skipTaskbar: true,
      resizable: false,
      show: false,
      webPreferences: {
        preload: join(__dirname, "../../preload.js"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    this.window.on("closed", () => {
      this.window = null;
    });

    this.window.on("moved", () => {
      this.snapToScreenEdge();
    });

    // "screen-saver" matches the screen-frame overlay and the control bar.
    // On Windows the lower "floating" level renders this PiP behind the
    // full-screen frame overlay, hiding the camera entirely.
    this.window.setAlwaysOnTop(true, "screen-saver");

    await (this.isDev ? this.window.loadURL(url) : this.window.loadFile(url, { query: texts }));

    if (!this.isDev) {
      this.window.webContents.send("set-camera-device", cameraDeviceId);
    }

    await new Promise<void>((resolve) => {
      let resolved = false;
      let timeout: NodeJS.Timeout;

      const handler = () => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeout);
          ipcMain.removeListener("camera-ready", handler);
          resolve();
        }
      };
      ipcMain.once("camera-ready", handler);

      timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          ipcMain.removeListener("camera-ready", handler);
          resolve();
        }
      }, 5000);
    });

    this.window.showInactive();
  }

  hide() {
    this.window?.destroy();
    this.window = null;
    this.targetDisplayId = undefined;
  }

  getWindow(): BrowserWindow | null {
    return this.window;
  }

  private getPosition(displayId?: string) {
    const displays = screen.getAllDisplays();
    const display = displayId
      ? (displays.find((d) => d.id.toString() === displayId || d.id === Number(displayId)) ??
        screen.getPrimaryDisplay())
      : screen.getPrimaryDisplay();

    const { x, y, width, height } = display.workArea;
    return {
      x: x + width - WINDOW_SIZE.width - MARGIN,
      y: y + height - WINDOW_SIZE.height - MARGIN,
    };
  }

  private snapToScreenEdge() {
    if (!this.window) return;

    const [windowX, windowY] = this.window.getPosition();
    const { width: windowWidth, height: windowHeight } = WINDOW_SIZE;

    const displays = screen.getAllDisplays();
    const targetDisplay = this.targetDisplayId
      ? (displays.find(
          (d) => d.id.toString() === this.targetDisplayId || d.id === Number(this.targetDisplayId),
        ) ?? screen.getPrimaryDisplay())
      : screen.getPrimaryDisplay();

    if (!targetDisplay) return;

    const {
      x: displayX,
      y: displayY,
      width: displayWidth,
      height: displayHeight,
    } = targetDisplay.workArea;
    const displayRight = displayX + displayWidth;
    const displayBottom = displayY + displayHeight;

    let newX = windowX;
    let newY = windowY;

    // Check if window has moved outside the target display and snap it back
    // Left edge
    if (windowX < displayX + SNAP_MARGIN) {
      newX = displayX + SNAP_MARGIN;
    }
    // Right edge
    else if (windowX + windowWidth > displayRight - SNAP_MARGIN) {
      newX = displayRight - windowWidth - SNAP_MARGIN;
    }
    // Top edge
    if (windowY < displayY + SNAP_MARGIN) {
      newY = displayY + SNAP_MARGIN;
    }
    // Bottom edge
    else if (windowY + windowHeight > displayBottom - SNAP_MARGIN) {
      newY = displayBottom - windowHeight - SNAP_MARGIN;
    }

    if (newX !== windowX || newY !== windowY) {
      this.window.setPosition(newX, newY);
    }
  }
}
