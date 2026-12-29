import { app, type BrowserWindow, Menu, nativeImage, Tray } from "electron";
import { IPC_CHANNELS } from "../../ipc/channels";
import { getIconPath } from "../../utils/path-utils";
import { mainI18n } from "../i18n/main-i18n";

type QuitHandler = () => void;

export class TrayManager {
  private tray: Tray | null = null;
  private mainWindow: BrowserWindow | null = null;
  private onQuitRequested: QuitHandler;
  private recordHotkeyString = "";

  constructor(onQuitRequested: QuitHandler) {
    this.onQuitRequested = onQuitRequested;
  }

  setMainWindow(window: BrowserWindow): void {
    this.mainWindow = window;
  }

  setRecordHotkey(hotkey: string): void {
    this.recordHotkeyString = hotkey;
    this.updateTrayMenu();
  }

  createTray(): void {
    const icon = nativeImage.createFromPath(getIconPath());
    this.tray = new Tray(icon.resize({ width: 16, height: 16 }));

    this.tray.setToolTip("YakShaver");
    this.updateTrayMenu();

    this.tray.on("click", () => {
      this.showWindow();
    });
  }

  private showWindow(): void {
    if (this.mainWindow) {
      this.mainWindow.show();
      if (this.mainWindow.isMinimized()) {
        this.mainWindow.restore();
      }
      this.mainWindow.focus();
    }
  }

  private buildTrayContextMenu(): Menu {
    const recordLabel = this.recordHotkeyString
      ? mainI18n.t("native:tray.recordWithHotkey", { hotkey: this.recordHotkeyString })
      : mainI18n.t("native:tray.record");

    return Menu.buildFromTemplate([
      {
        label: recordLabel,
        click: () => {
          this.openSourcePicker();
        },
      },
      { type: "separator" },
      {
        label: mainI18n.t("native:tray.open"),
        click: () => {
          this.showWindow();
        },
      },
      { type: "separator" },
      {
        label: mainI18n.t("native:tray.quit"),
        click: () => {
          this.onQuitRequested();
          app.quit();
        },
      },
    ]);
  }

  private openSourcePicker(): void {
    if (this.mainWindow) {
      this.showWindow();
      this.mainWindow.webContents.send(IPC_CHANNELS.OPEN_SOURCE_PICKER);
    }
  }

  updateTrayMenu(): void {
    if (this.tray) {
      this.tray.setContextMenu(this.buildTrayContextMenu());
    }
  }

  destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
