import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { LanguageSetting } from "./LanguageSetting";

const { get, update, getLanguage, onLanguageUpdate } = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
  getLanguage: vi.fn(),
  onLanguageUpdate: vi.fn(),
}));

vi.mock("@/services/ipc-client", () => ({
  ipcClient: { userSettings: { get, update, getLanguage, onLanguageUpdate } },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe("LanguageSetting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockReset().mockResolvedValue({ language: "system" });
    getLanguage.mockReset().mockResolvedValue({ language: "en", isSelectable: true });
    update.mockReset().mockResolvedValue({ success: true });
    onLanguageUpdate.mockReset().mockReturnValue(() => {});
  });

  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage("en");
    });
  });

  it("renders nothing when the build does not offer a language choice", async () => {
    getLanguage.mockResolvedValue({ language: "en", isSelectable: false });

    const { container } = render(<LanguageSetting isActive={true} />);

    await waitFor(() => expect(getLanguage).toHaveBeenCalled());
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });

  it("marks the saved language as selected", async () => {
    get.mockResolvedValue({ language: "zh-CN" });

    render(<LanguageSetting isActive={true} />);

    expect(await screen.findByRole("button", { name: "简体中文" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Match system" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("saves the chosen language", async () => {
    render(<LanguageSetting isActive={true} />);

    await userEvent.click(await screen.findByRole("button", { name: "简体中文" }));

    expect(update).toHaveBeenCalledWith({ language: "zh-CN" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "简体中文" })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
  });

  it("confirms the change in the new language", async () => {
    update.mockImplementation(async () => {
      await i18n.changeLanguage("zh-CN");
      return { success: true };
    });
    render(<LanguageSetting isActive={true} />);

    await userEvent.click(await screen.findByRole("button", { name: "简体中文" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("语言已更新"));
  });

  it("re-renders in Chinese when the language changes", async () => {
    render(<LanguageSetting isActive={true} />);
    await screen.findByText("Language");

    await act(async () => {
      await i18n.changeLanguage("zh-CN");
    });

    expect(screen.getByText("语言")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "跟随系统" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
  });

  it("keeps the previous choice and reports the error when saving fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    update.mockResolvedValue({ success: false, error: "boom" });
    render(<LanguageSetting isActive={true} />);

    await userEvent.click(await screen.findByRole("button", { name: "简体中文" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("boom")));
    expect(screen.getByRole("button", { name: "Match system" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("follows a change made outside the panel, such as from the CLI", async () => {
    get.mockResolvedValue({ language: "en" });
    render(<LanguageSetting isActive={true} />);
    expect(await screen.findByRole("button", { name: "English" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    get.mockResolvedValue({ language: "zh-CN" });
    await act(async () => {
      for (const [notify] of onLanguageUpdate.mock.calls) notify("zh-CN");
    });

    expect(screen.getByRole("button", { name: "简体中文" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "English" }));
    expect(update).toHaveBeenCalledWith({ language: "en" });
  });

  it("stops following changes after unmount", async () => {
    const unsubscribe = vi.fn();
    onLanguageUpdate.mockReturnValue(unsubscribe);
    const { unmount } = render(<LanguageSetting isActive={true} />);
    await screen.findByText("Language");

    unmount();

    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("does not load settings when inactive", () => {
    render(<LanguageSetting isActive={false} />);
    expect(get).not.toHaveBeenCalled();
  });
});
