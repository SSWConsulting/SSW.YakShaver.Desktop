import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchProjectSummaries: vi.fn(),
  getLocal: vi.fn(),
  isAuthenticated: vi.fn(),
}));

vi.mock("../portal/portal-projects", () => ({
  fetchProjectSummaries: mocks.fetchProjectSummaries,
}));
vi.mock("../storage/custom-prompt-storage", () => ({
  CustomPromptStorage: { getInstance: () => ({ getAllPrompts: mocks.getLocal }) },
}));
vi.mock("../auth/identity-server-auth", () => ({
  IdentityServerAuthService: {
    getInstance: () => ({
      isAuthenticated: mocks.isAuthenticated,
      getAccessToken: async () => "test",
    }),
  },
}));
vi.mock("../../utils/error-utils", () => ({
  formatErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

import { PromptManager } from "./prompt-manager";

const REMOTE = { id: "p1", name: "Acme", description: undefined, source: "remote" };

describe("PromptManager.getAllPrompts", () => {
  beforeEach(() => {
    mocks.fetchProjectSummaries.mockReset().mockResolvedValue([{ id: "p1", title: "Acme" }]);
    mocks.getLocal.mockReset().mockResolvedValue([]);
    mocks.isAuthenticated.mockReset().mockResolvedValue(true);
  });

  it("tries once more when the portal cannot be reached", async () => {
    mocks.fetchProjectSummaries.mockRejectedValueOnce(new Error("connect ETIMEDOUT"));

    expect(await PromptManager.getInstance().getAllPrompts()).toEqual({
      prompts: [REMOTE],
      portalUnavailable: false,
    });
  });

  it("fails when the projects cannot be loaded, instead of reporting that there are none", async () => {
    mocks.fetchProjectSummaries.mockRejectedValue(new Error("connect ETIMEDOUT"));

    await expect(PromptManager.getInstance().getAllPrompts()).rejects.toMatchObject({
      code: "workflow.projectsUnavailable",
      params: { detail: "connect ETIMEDOUT" },
    });
    expect(mocks.fetchProjectSummaries).toHaveBeenCalledTimes(2);
  });

  it("still offers local prompts when the portal cannot be reached", async () => {
    mocks.fetchProjectSummaries.mockRejectedValue(new Error("connect ETIMEDOUT"));
    mocks.getLocal.mockResolvedValue([{ id: "l1", name: "Local" }]);

    expect(await PromptManager.getInstance().getAllPrompts()).toEqual({
      prompts: [{ id: "l1", name: "Local", description: undefined, source: "local" }],
      portalUnavailable: true,
    });
  });

  it("does not ask the portal when the user is signed out", async () => {
    mocks.isAuthenticated.mockResolvedValue(false);

    expect(await PromptManager.getInstance().getAllPrompts()).toEqual({
      prompts: [],
      portalUnavailable: false,
    });
    expect(mocks.fetchProjectSummaries).not.toHaveBeenCalled();
  });
});
