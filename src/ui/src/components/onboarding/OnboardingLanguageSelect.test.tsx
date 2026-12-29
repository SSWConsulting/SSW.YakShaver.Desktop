import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { OnboardingLanguageSelect } from "./OnboardingLanguageSelect";

const { get, update, onLanguageUpdate } = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
  onLanguageUpdate: vi.fn(() => () => {}),
}));

vi.mock("@/services/ipc-client", () => ({
  ipcClient: { userSettings: { get, update, onLanguageUpdate } },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe("OnboardingLanguageSelect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has neither, and Radix's select needs both.
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    Element.prototype.scrollIntoView = vi.fn();
    get.mockResolvedValue({ language: "system" });
    update.mockImplementation(async ({ language }: { language: string }) => {
      await i18n.changeLanguage(language);
      return { success: true };
    });
  });

  afterEach(async () => {
    await act(() => i18n.changeLanguage("en"));
  });

  it("starts on the system language and switches to the chosen one", async () => {
    render(<OnboardingLanguageSelect />);
    const select = await screen.findByRole("combobox", { name: "Language" });
    expect(select).toHaveTextContent("Match system");

    await userEvent.click(select);
    await userEvent.click(screen.getByRole("option", { name: "简体中文" }));

    expect(update).toHaveBeenCalledWith({ language: "zh-CN" });
    expect(await screen.findByRole("combobox", { name: "语言" })).toHaveTextContent("简体中文");
  });

  it("keeps the previous choice and reports the error when saving fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    update.mockResolvedValue({ success: false, error: "boom" });
    render(<OnboardingLanguageSelect />);

    await userEvent.click(await screen.findByRole("combobox"));
    await userEvent.click(screen.getByRole("option", { name: "简体中文" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("boom")));
    expect(screen.getByRole("combobox")).toHaveTextContent("Match system");
  });

  it("is hidden until the saved language is known", async () => {
    get.mockReturnValue(new Promise(() => {}));
    const { container } = render(<OnboardingLanguageSelect />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });
});
