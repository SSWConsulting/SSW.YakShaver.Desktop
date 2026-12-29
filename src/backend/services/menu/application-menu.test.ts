import type { MenuItemConstructorOptions } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mainI18n } from "../i18n/main-i18n";
import { buildApplicationMenuTemplate } from "./application-menu";

function build(options: { platform: NodeJS.Platform; isDev?: boolean }) {
  return buildApplicationMenuTemplate({
    platform: options.platform,
    isDev: options.isDev ?? false,
    onQuit: vi.fn(),
    onAbout: vi.fn(),
  });
}

function submenuOf(item: MenuItemConstructorOptions | undefined): MenuItemConstructorOptions[] {
  if (!Array.isArray(item?.submenu)) throw new Error("Expected a submenu");
  return item.submenu;
}

function labels(items: MenuItemConstructorOptions[]) {
  return items.filter((item) => item.type !== "separator").map((item) => item.label);
}

describe("buildApplicationMenuTemplate", () => {
  afterEach(async () => {
    await mainI18n.changeLanguage("en");
  });

  it("keeps the English menu on Windows", () => {
    const template = build({ platform: "win32" });

    expect(labels(template)).toEqual(["File", "Edit", "View", "Help"]);
    expect(labels(submenuOf(template[0]))).toEqual(["Quit"]);
    expect(labels(submenuOf(template[1]))).toEqual([
      "Undo",
      "Redo",
      "Cut",
      "Copy",
      "Paste",
      "Select All",
    ]);
    expect(labels(submenuOf(template[2]))).toEqual([
      "Reload",
      "Force Reload",
      "Actual Size",
      "Zoom In",
      "Zoom Out",
    ]);
    expect(labels(submenuOf(template[3]))).toEqual(["About YakShaver"]);
  });

  it("translates the menu to Chinese", async () => {
    await mainI18n.changeLanguage("zh-CN");

    const template = build({ platform: "win32" });

    expect(labels(template)).toEqual(["文件", "编辑", "视图", "帮助"]);
    expect(labels(submenuOf(template[1]))).toEqual([
      "撤销",
      "重做",
      "剪切",
      "复制",
      "粘贴",
      "全选",
    ]);
  });

  it("adds developer tools to the View menu in every language", async () => {
    await mainI18n.changeLanguage("zh-CN");

    const template = build({ platform: "win32", isDev: true });

    const viewMenu = template.find((item) => item.id === "view");
    expect(submenuOf(viewMenu).at(-1)).toMatchObject({
      role: "toggleDevTools",
      label: "切换开发者工具",
    });
  });

  it("omits developer tools outside development", () => {
    const viewMenu = build({ platform: "win32" }).find((item) => item.id === "view");
    expect(submenuOf(viewMenu).some((item) => item.role === "toggleDevTools")).toBe(false);
  });

  it("lists the application menu items explicitly on macOS", async () => {
    await mainI18n.changeLanguage("zh-CN");

    const template = build({ platform: "darwin" });

    expect(labels(template)).toEqual(["YakShaver", "文件", "编辑", "视图"]);
    expect(
      submenuOf(template[0])
        .filter((item) => item.type !== "separator")
        .map((item) => [item.role, item.label]),
    ).toEqual([
      ["about", "关于 YakShaver"],
      ["services", "服务"],
      ["hide", "隐藏 YakShaver"],
      ["hideOthers", "隐藏其他"],
      ["unhide", "全部显示"],
      ["quit", "退出 YakShaver"],
    ]);
  });
});
