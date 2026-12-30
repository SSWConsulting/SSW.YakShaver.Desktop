import { WORKFLOW_STAGE_ORDER } from "@shared/types/workflow";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useShaveManager } from "./useShaveManager";

const { update, onProgressNeo } = vi.hoisted(() => ({ update: vi.fn(), onProgressNeo: vi.fn() }));

vi.mock("../services/ipc-client", () => ({
  ipcClient: { shave: { update, getById: vi.fn() }, workflow: { onProgressNeo } },
}));

function makeState(finalOutput: string) {
  const state = Object.fromEntries(
    WORKFLOW_STAGE_ORDER.map((stage) => [
      stage,
      { stage, status: "completed" } as Record<string, string>,
    ]),
  );
  state.executing_task.payload = JSON.stringify({ finalOutput });
  return state;
}

function finishRun(finalOutput: string) {
  renderHook(() => useShaveManager());
  onProgressNeo.mock.calls[0][0]({ shaveId: "shave-1", state: makeState(finalOutput) });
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

  describe("when the video is uploaded again for an existing work item", () => {
    const failedUpload = makeState('{"Status":"Success"}');
    failedUpload.uploading_video.status = "failed";
    failedUpload.updating_metadata.status = "skipped";
    const uploading = makeState('{"Status":"Success"}');
    uploading.uploading_video.status = "in_progress";
    uploading.updating_metadata.status = "not_started";

    it("saves the status again when the upload fails a second time", async () => {
      renderHook(() => useShaveManager());
      const send = (state: unknown) =>
        onProgressNeo.mock.calls[0][0]({ shaveId: "shave-1", state });

      send(failedUpload);
      send(uploading);
      send(failedUpload);

      await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      expect(update).toHaveBeenLastCalledWith("shave-1", { shaveStatus: "Failed" });
    });

    it("keeps the title of the work item", async () => {
      const uploaded = makeState('{"Status":"Success"}');
      uploaded.uploading_video.payload = JSON.stringify({
        sourceOrigin: "upload",
        uploadResult: { success: true, data: { url: "https://youtu.be/abc", title: "Recording" } },
      });
      renderHook(() => useShaveManager());
      onProgressNeo.mock.calls[0][0]({ shaveId: "shave-1", state: uploaded });

      await waitFor(() =>
        expect(update).toHaveBeenCalledWith("shave-1", { shaveStatus: "Completed" }),
      );
      expect(update).toHaveBeenCalledWith("shave-1", { videoEmbedUrl: "https://youtu.be/abc" });
      expect(update).not.toHaveBeenCalledWith("shave-1", { title: "Recording" });
    });
  });
});
