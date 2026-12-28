import type { MenuItemConstructorOptions } from "electron";
import { mainI18n } from "../i18n/main-i18n";

const VIEW_MENU_ID = "view";
const APP_NAME = "YakShaver";

interface ApplicationMenuOptions {
  platform: NodeJS.Platform;
  isDev: boolean;
  onQuit: () => void;
  onAbout: () => void;
}

/**
 * Builds the application menu in the current app language. Items with a `role` still get a label,
 * because Electron's own role labels don't follow the language chosen in the app.
 */
export function buildApplicationMenuTemplate({
  platform,
  isDev,
  onQuit,
  onAbout,
}: ApplicationMenuOptions): MenuItemConstructorOptions[] {
  const t = mainI18n.getFixedT(null, "native", "menu");
  const isMac = platform === "darwin";

  // Spelled out instead of `role: "appMenu"`, whose submenu can't be relabelled.
  const appMenu: MenuItemConstructorOptions = {
    label: APP_NAME,
    submenu: [
      { role: "about", label: t("about") },
      { type: "separator" },
      { role: "services", label: t("services") },
      { type: "separator" },
      { role: "hide", label: t("hide") },
      { role: "hideOthers", label: t("hideOthers") },
      { role: "unhide", label: t("showAll") },
      { type: "separator" },
      { role: "quit", label: t("quitApp") },
    ],
  };

  const devToolsItems: MenuItemConstructorOptions[] = isDev
    ? [{ type: "separator" }, { role: "toggleDevTools", label: t("toggleDevTools") }]
    : [];

  const helpMenu: MenuItemConstructorOptions = {
    label: t("help"),
    submenu: [{ label: t("about"), click: onAbout }],
  };

  return [
    ...(isMac ? [appMenu] : []),
    {
      label: t("file"),
      submenu: [{ label: t("quit"), accelerator: "CmdOrCtrl+Q", click: onQuit }],
    },
    {
      label: t("edit"),
      submenu: [
        { role: "undo", label: t("undo") },
        { role: "redo", label: t("redo") },
        { type: "separator" },
        { role: "cut", label: t("cut") },
        { role: "copy", label: t("copy") },
        { role: "paste", label: t("paste") },
        { role: "selectAll", label: t("selectAll") },
      ],
    },
    {
      id: VIEW_MENU_ID,
      label: t("view"),
      submenu: [
        { role: "reload", label: t("reload") },
        { role: "forceReload", label: t("forceReload") },
        { type: "separator" },
        { role: "resetZoom", label: t("resetZoom") },
        { role: "zoomIn", label: t("zoomIn") },
        { role: "zoomOut", label: t("zoomOut") },
        ...devToolsItems,
      ],
    },
    ...(isMac ? [] : [helpMenu]),
  ];
}
