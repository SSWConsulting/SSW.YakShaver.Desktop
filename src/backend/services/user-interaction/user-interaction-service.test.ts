import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  InteractionRequest,
  ProjectSelectionPayload,
} from "../../../shared/types/user-interaction";

const { send, settings } = vi.hoisted(() => ({
  send: vi.fn(),
  settings: { toolApprovalMode: "yolo" },
}));

vi.mock("electron", () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, webContents: { send } }],
  },
}));
vi.mock("../storage/user-settings-storage", () => ({
  UserSettingsStorage: { getInstance: () => ({ getSettingsAsync: async () => settings }) },
}));

import { UserInteractionService } from "./user-interaction-service";

const allProjects: ProjectSelectionPayload["allProjects"] = [
  { id: "proj-1", name: "One" },
  { id: "proj-2", name: "Two" },
];

describe("UserInteractionService.requestProjectSelection", () => {
  const service = UserInteractionService.getInstance();

  beforeEach(() => {
    send.mockReset();
  });

  it.each([
    "yolo",
    "wait",
    "ask",
  ])("waits for the user in %s mode when nothing was suggested, since there is nothing to approve", async (mode) => {
    settings.toolApprovalMode = mode;

    const pending = service.requestProjectSelection({ allProjects });
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const request = send.mock.calls[0][1] as InteractionRequest;

    expect(request.autoApproveAt).toBeUndefined();
    service.resolveInteraction(request.requestId, { kind: "select", projectId: "proj-2" });
    expect(await pending).toEqual({ kind: "select", projectId: "proj-2" });
  });

  it("still accepts the suggestion without asking in yolo mode", async () => {
    settings.toolApprovalMode = "yolo";

    const response = await service.requestProjectSelection({
      selectedProject: { id: "proj-1", name: "One", reason: "Best match" },
      allProjects,
    });

    expect(response).toEqual({ kind: "select", projectId: "proj-1" });
    expect(send).not.toHaveBeenCalled();
  });
});
