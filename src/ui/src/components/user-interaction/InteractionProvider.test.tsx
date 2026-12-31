import type { InteractionRequest } from "@shared/types/user-interaction";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const userInteraction = vi.hoisted(() => ({
  getCurrentRequest: vi.fn(),
  onRequest: vi.fn(),
  sendResponse: vi.fn(),
}));
vi.mock("../../services/ipc-client", () => ({ ipcClient: { userInteraction } }));
vi.mock("../workflow/PromptSelectionDialog", () => ({ PromptSelectionDialog: () => null }));
vi.mock("../workflow/ApprovalDialog", () => ({
  ApprovalDialog: ({
    request,
    onSubmit,
  }: {
    request: InteractionRequest;
    onSubmit: (data: unknown) => void;
  }) => (
    <button type="button" onClick={() => onSubmit({ kind: "approve" })}>
      {request.requestId}
    </button>
  ),
}));

import { InteractionProvider } from "./InteractionProvider";

const makeRequest = (requestId: string): InteractionRequest => ({
  requestId,
  type: "tool_approval",
  payload: {},
});

describe("InteractionProvider", () => {
  let show: (request: InteractionRequest | null) => void;

  beforeEach(() => {
    userInteraction.getCurrentRequest.mockReset().mockResolvedValue(null);
    userInteraction.sendResponse.mockReset().mockResolvedValue(true);
    userInteraction.onRequest.mockReset().mockImplementation((callback) => {
      show = callback;
      return () => {};
    });
  });

  it("shows the question that was open before the window reloaded", async () => {
    userInteraction.getCurrentRequest.mockResolvedValue(makeRequest("open-before"));
    render(<InteractionProvider>app</InteractionProvider>);

    expect(await screen.findByText("open-before")).toBeInTheDocument();
  });

  it("keeps the next question that arrives while the first answer is being sent", async () => {
    render(<InteractionProvider>app</InteractionProvider>);
    act(() => show(makeRequest("first")));
    userInteraction.sendResponse.mockImplementation(async () => {
      show(makeRequest("second"));
      return true;
    });

    await userEvent.click(screen.getByText("first"));

    expect(await screen.findByText("second")).toBeInTheDocument();
  });

  it("closes the dialog when its run has ended", async () => {
    render(<InteractionProvider>app</InteractionProvider>);
    act(() => show(makeRequest("first")));
    act(() => show(null));

    expect(screen.queryByText("first")).not.toBeInTheDocument();
  });
});
