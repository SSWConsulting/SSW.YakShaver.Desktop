import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Shave, ShaveStatus } from "../../types";

const { workflow, toast } = vi.hoisted(() => ({
  workflow: { stop: vi.fn(), retryShave: vi.fn() },
  toast: { error: vi.fn(), info: vi.fn() },
}));
vi.mock("../../services/ipc-client", () => ({ ipcClient: { workflow } }));
vi.mock("sonner", () => ({ toast }));

import { ShaveAction } from "./ShaveAction";

function renderAction(shaveStatus: ShaveStatus, workItemUrl: string | null = null) {
  const shave = { id: "shave-1", shaveStatus, workItemUrl } as Shave;
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<ShaveAction shave={shave} />} />
        <Route path="/workflow/shave-1" element={<p>progress page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ShaveAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stops a running shave and says that the current step finishes first", async () => {
    workflow.stop.mockResolvedValue({ success: true });
    renderAction(ShaveStatus.Processing);

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));

    expect(workflow.stop).toHaveBeenCalledWith("shave-1");
    expect(toast.info).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Stop" })).toBeDisabled();
  });

  it("shows why a shave cannot be stopped", async () => {
    workflow.stop.mockResolvedValue({ success: false, error: "not running" });
    renderAction(ShaveStatus.Processing);

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));

    expect(toast.error).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
  });

  it("retries a failed shave and opens its progress", async () => {
    workflow.retryShave.mockReturnValue(new Promise(() => {}));
    renderAction(ShaveStatus.Failed);

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(workflow.retryShave).toHaveBeenCalledWith("shave-1");
    expect(await screen.findByText("progress page")).toBeInTheDocument();
  });

  it("links to the work item of a failed shave, because a retry could file it twice", () => {
    renderAction(ShaveStatus.Failed, "https://github.com/acme/demo/issues/7");

    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "https://github.com/acme/demo/issues/7",
    );
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});
