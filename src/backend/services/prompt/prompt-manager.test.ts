import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchProjectSummaries: vi.fn(),
  getLocal: vi.fn(),
  hasSession: vi.fn(),
  getAccessToken: vi.fn(),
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
      hasSession: mocks.hasSession,
      getAccessToken: mocks.getAccessToken,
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
    mocks.hasSession.mockReset().mockReturnValue(true);
    mocks.getAccessToken.mockReset().mockResolvedValue("test");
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
    mocks.hasSession.mockReturnValue(false);
    mocks.getAccessToken.mockResolvedValue(null);

    expect(await PromptManager.getInstance().getAllPrompts()).toEqual({
      prompts: [],
      portalUnavailable: false,
    });
    expect(mocks.fetchProjectSummaries).not.toHaveBeenCalled();
  });

  it("reports the portal as unavailable when the sign-in cannot be renewed", async () => {
    mocks.getAccessToken.mockResolvedValue(null);
    mocks.getLocal.mockResolvedValue([{ id: "l1", name: "Local" }]);

    expect(await PromptManager.getInstance().getAllPrompts()).toMatchObject({
      prompts: [{ id: "l1" }],
      portalUnavailable: true,
    });
  });

  it("fails without local prompts when the sign-in cannot be renewed", async () => {
    mocks.getAccessToken.mockResolvedValue(null);

    await expect(PromptManager.getInstance().getAllPrompts()).rejects.toMatchObject({
      code: "workflow.projectsUnavailable",
    });
  });
});
