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

  it.each([
    "yolo",
    "wait",
    "ask",
  ])("waits for the user in %s mode when the AI is unsure about its suggestion", async (mode) => {
    settings.toolApprovalMode = mode;
    service.setShaveAutoApprove("unsure-shave");

    const pending = service.requestProjectSelection(
      {
        selectedProject: { id: "proj-1", name: "One", reason: "Sounds similar", confident: false },
        allProjects,
      },
      { shaveId: "unsure-shave" },
    );
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const request = send.mock.calls[0][1] as InteractionRequest;

    expect(request.autoApproveAt).toBeUndefined();
    service.resolveInteraction(request.requestId, { kind: "select", projectId: "proj-2" });
    expect(await pending).toEqual({ kind: "select", projectId: "proj-2" });
  });

  it("still accepts a confident suggestion without asking in yolo mode", async () => {
    settings.toolApprovalMode = "yolo";

    const response = await service.requestProjectSelection({
      selectedProject: { id: "proj-1", name: "One", reason: "Best match", confident: true },
      allProjects,
    });

    expect(response).toEqual({ kind: "select", projectId: "proj-1" });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("UserInteractionService with several questions", () => {
  const service = UserInteractionService.getInstance();
  const lastSent = () => send.mock.lastCall?.[1] as InteractionRequest | null;

  beforeEach(() => {
    send.mockReset();
  });

  it("shows one question at a time and starts the next one's countdown when it is shown", async () => {
    settings.toolApprovalMode = "wait";
    const first = service.requestToolApproval("first", {});
    const second = service.requestToolApproval("second", {});
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(send).toHaveBeenCalledOnce();
    const shownFirst = lastSent();
    expect(shownFirst).toMatchObject({ payload: { toolName: "first" } });
    expect(service.getCurrentRequest()).toEqual(shownFirst);

    service.resolveInteraction(shownFirst?.requestId ?? "", { kind: "approve" });

    expect(await first).toEqual({ kind: "approve" });
    const shownSecond = lastSent();
    expect(shownSecond).toMatchObject({ payload: { toolName: "second" } });
    expect(shownSecond?.autoApproveAt).toBeGreaterThan(shownFirst?.autoApproveAt ?? 0);
    service.resolveInteraction(shownSecond?.requestId ?? "", { kind: "approve" });
    await second;
    expect(service.getCurrentRequest()).toBeNull();
  });

  it("closes the question when the run that asked it ends", async () => {
    settings.toolApprovalMode = "ask";
    const run = new AbortController();
    const answer = service.requestToolApproval("tool", {}, { signal: run.signal });
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());

    run.abort();

    expect(await answer).toEqual({ kind: "deny_stop" });
    expect(lastSent()).toBeNull();
  });

  it("waits for the answer inside waitForUser, but not when nothing is asked", async () => {
    let waits = 0;
    let waiting = false;
    const waitForUser = async <T>(ask: () => Promise<T>): Promise<T> => {
      waits += 1;
      waiting = true;
      try {
        return await ask();
      } finally {
        waiting = false;
      }
    };
    settings.toolApprovalMode = "yolo";
    await service.requestToolApproval("tool", {}, { waitForUser });
    expect(waits).toBe(0);

    settings.toolApprovalMode = "ask";
    const answer = service.requestToolApproval("tool", {}, { waitForUser });
    await vi.waitFor(() => expect(waiting).toBe(true));
    service.resolveInteraction(lastSent()?.requestId ?? "", { kind: "approve" });

    expect(await answer).toEqual({ kind: "approve" });
    expect(waiting).toBe(false);
  });
});
