import { AppError } from "@shared/utils/app-error";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SourcePickerDialog } from "./SourcePickerDialog";

const { listSources } = vi.hoisted(() => ({ listSources: vi.fn() }));

vi.mock("../../services/ipc-client", () => ({
  ipcClient: { screenRecording: { listSources } },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const renderDialog = () =>
  render(<SourcePickerDialog open onOpenChange={vi.fn()} onSelect={vi.fn()} />);

describe("SourcePickerDialog", () => {
  beforeEach(() => {
    vi.stubGlobal("electronAPI", {
      screenRecording: { highlightSourceSelection: vi.fn().mockResolvedValue(undefined) },
    });
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(new Error("no device")),
        enumerateDevices: vi.fn().mockResolvedValue([]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("asks for the macOS permission when the error code says it is missing", async () => {
    listSources.mockRejectedValue(new AppError("recording.permissionDenied"));
    renderDialog();
    expect(await screen.findByText("Permission Required")).toBeInTheDocument();
  });

  it("shows a plain error for any other failure", async () => {
    listSources.mockRejectedValue(new Error("boom"));
    renderDialog();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Failed to fetch screen sources, please try again."),
    );
    expect(screen.queryByText("Permission Required")).not.toBeInTheDocument();
  });
});
