import { WORKFLOW_STAGE_ORDER } from "@shared/types/workflow";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useShaveManager } from "./useShaveManager";

const { update, onProgressNeo } = vi.hoisted(() => ({ update: vi.fn(), onProgressNeo: vi.fn() }));

vi.mock("../services/ipc-client", () => ({
  ipcClient: { shave: { update, getById: vi.fn() }, workflow: { onProgressNeo } },
}));

function finishRun(finalOutput: string) {
  const state = Object.fromEntries(
    WORKFLOW_STAGE_ORDER.map((stage) => [
      stage,
      { stage, status: "completed" } as Record<string, string>,
    ]),
  );
  state.executing_task.payload = JSON.stringify({ finalOutput });
  renderHook(() => useShaveManager());
  onProgressNeo.mock.calls[0][0]({ shaveId: "shave-1", state });
}

describe("useShaveManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    update.mockResolvedValue({ success: true });
    onProgressNeo.mockReturnValue(() => undefined);
  });

  it("saves the work item link when a run ends", async () => {
    finishRun('{"Status":"Success","Issue URL":"https://x/1"}');

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith("shave-1", {
        shaveStatus: "Completed",
        workItemUrl: "https://x/1",
      }),
    );
  });

  it("keeps the link that the backend saved when the final output has none", async () => {
    finishRun('{"Status":"Success"}');

    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls).toEqual([["shave-1", { shaveStatus: "Completed" }]]);
  });
});
