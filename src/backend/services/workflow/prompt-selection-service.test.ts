import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LanguageModelProvider } from "../mcp/language-model-provider";
import { PromptSelectionService } from "./prompt-selection-service";
import { WorkflowCancelledError } from "./workflow-cancelled-error";

const requestProjectSelection = vi.fn();
const getAllPrompts = vi.fn();

// The real PromptManager reaches for portal auth/config/storage singletons; the selection logic
// under test only needs the prompt list and the details lookup.
vi.mock("../prompt/prompt-manager", () => ({
  PromptManager: {
    getInstance: () => ({
      getAllPrompts: () => getAllPrompts(),
      getProjectDetails: async () => ({
        id: "proj-1",
        name: "My Project",
        desktopAgentProjectPrompt: "Create the issue.",
      }),
    }),
  },
}));

vi.mock("../user-interaction/user-interaction-service", () => ({
  UserInteractionService: { getInstance: () => ({ requestProjectSelection }) },
}));

const PROJECT = {
  id: "proj-1",
  name: "My Project",
  description: "The primary project",
  source: "local",
};

function makeModelProvider(
  generateObject = vi
    .fn()
    .mockResolvedValue({ id: "proj-1", reason: "Best match", confident: true }),
): LanguageModelProvider {
  return { generateObject } as unknown as LanguageModelProvider;
}

beforeEach(() => {
  requestProjectSelection.mockReset();
  getAllPrompts.mockReset().mockResolvedValue({ prompts: [PROJECT], portalUnavailable: false });
});

describe("PromptSelectionService stop handling", () => {
  it("aborts the workflow when the user stops from the confirmation dialog", async () => {
    requestProjectSelection.mockResolvedValueOnce({ kind: "stop" });

    await expect(
      PromptSelectionService.getInstance().getConfirmedProjectDetails(
        makeModelProvider(),
        "a transcript",
      ),
    ).rejects.toThrow(WorkflowCancelledError);
  });

  it("reports the stop as a user-facing outcome rather than an internal error", async () => {
    requestProjectSelection.mockResolvedValueOnce({ kind: "stop" });

    await expect(
      PromptSelectionService.getInstance().getConfirmedProjectDetails(
        makeModelProvider(),
        "a transcript",
      ),
    ).rejects.toThrow(new WorkflowCancelledError().message);
  });

  it("still returns the confirmed prompt when the user selects one", async () => {
    requestProjectSelection.mockResolvedValueOnce({ kind: "select", projectId: "proj-1" });

    const details = await PromptSelectionService.getInstance().getConfirmedProjectDetails(
      makeModelProvider(),
      "a transcript",
    );

    expect(details?.name).toBe("My Project");
    expect(details?.selectionReason).toBe("Best match");
  });
});

describe("PromptSelectionService confidence", () => {
  it.each([
    ["is confident", { confident: true }, true],
    ["is unsure", { confident: false }, false],
  ])("passes on that the model %s", async (_case, answer, confident) => {
    requestProjectSelection.mockResolvedValueOnce({ kind: "select", projectId: "proj-1" });
    const generateObject = vi.fn().mockResolvedValue({ id: "proj-1", reason: "Why", ...answer });

    await PromptSelectionService.getInstance().getConfirmedProjectDetails(
      makeModelProvider(generateObject),
      "a transcript",
    );

    expect(requestProjectSelection).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedProject: expect.objectContaining({ id: "proj-1", confident }),
      }),
      expect.anything(),
    );
  });
});

describe("PromptSelectionService without a matching project", () => {
  const select = (provider: LanguageModelProvider) =>
    PromptSelectionService.getInstance().getConfirmedProjectDetails(provider, "a transcript");

  it.each([
    [
      "the model finds no relevant project",
      vi
        .fn()
        .mockResolvedValue({ id: "0000-0000-0000-0000", reason: "None fits", confident: false }),
    ],
    ["the model request fails", vi.fn().mockRejectedValue(new Error("offline"))],
  ])("asks the user to choose when %s", async (_case, generateObject) => {
    requestProjectSelection.mockResolvedValueOnce({ kind: "select", projectId: "proj-1" });

    const details = await select(makeModelProvider(generateObject));

    expect(requestProjectSelection).toHaveBeenCalledWith(
      { selectedProject: undefined, allProjects: [PROJECT], portalUnavailable: false },
      expect.anything(),
    );
    expect(details?.name).toBe("My Project");
  });

  it("lets the user choose without a suggestion when the portal projects are missing", async () => {
    getAllPrompts.mockResolvedValue({ prompts: [PROJECT], portalUnavailable: true });
    requestProjectSelection.mockResolvedValueOnce({ kind: "select", projectId: "proj-1" });
    const generateObject = vi.fn();

    const details = await select(makeModelProvider(generateObject));

    expect(generateObject).not.toHaveBeenCalled();
    expect(requestProjectSelection).toHaveBeenCalledWith(
      { selectedProject: undefined, allProjects: [PROJECT], portalUnavailable: true },
      expect.anything(),
    );
    expect(details?.name).toBe("My Project");
  });

  it("stops instead of using the suggestion when the run was stopped during the question", async () => {
    const stop = new AbortController();
    requestProjectSelection.mockImplementationOnce(async () => {
      stop.abort();
      return { kind: "deny_stop" };
    });

    await expect(
      PromptSelectionService.getInstance().getConfirmedProjectDetails(
        makeModelProvider(),
        "transcript",
        "shave-1",
        stop.signal,
      ),
    ).rejects.toThrow(WorkflowCancelledError);
  });

  it("does not open an empty dialog when there is no project to choose from", async () => {
    getAllPrompts.mockResolvedValue({ prompts: [], portalUnavailable: false });

    expect(await select(makeModelProvider())).toBeNull();
    expect(requestProjectSelection).not.toHaveBeenCalled();
  });
});
