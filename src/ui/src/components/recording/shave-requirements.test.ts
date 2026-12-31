import { beforeEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  getConfig: vi.fn(),
  checkOrchestratorReadiness: vi.fn(),
  listServers: vi.fn(),
  checkServerHealthAsync: vi.fn(),
}));
vi.mock("@/services/ipc-client", () => ({ ipcClient: { llm: ipc, mcp: ipc } }));

import { PRESET_SERVER_IDS } from "@shared/mcp/preset-servers";
import { findMissingRequirements } from "./shave-requirements";

const MODEL = { provider: "openai", model: null, apiKey: "test-key" };
const GITHUB = { id: PRESET_SERVER_IDS.GITHUB, name: "GitHub", enabled: true };
const CUSTOM = { id: "custom", name: "My tracker", enabled: true };
const BUILTIN = { id: "builtin", name: "Yak_Video_Tools", builtin: true, enabled: true };

describe("findMissingRequirements", () => {
  beforeEach(() => {
    ipc.getConfig.mockResolvedValue({ languageModel: MODEL, transcriptionModel: MODEL });
    ipc.listServers.mockResolvedValue([BUILTIN, GITHUB]);
    ipc.checkServerHealthAsync.mockResolvedValue({ isHealthy: true });
  });

  it("finds nothing when everything is set up", async () => {
    expect(await findMissingRequirements(true)).toEqual([]);
  });

  it("lists everything that is missing at once", async () => {
    ipc.getConfig.mockResolvedValue(null);
    ipc.listServers.mockResolvedValue([BUILTIN]);

    expect(await findMissingRequirements(false)).toEqual([
      "videoHost",
      "languageModel",
      "transcriptionModel",
      "mcpMissing",
    ]);
  });

  it("reports a model whose API key is empty", async () => {
    ipc.getConfig.mockResolvedValue({
      languageModel: MODEL,
      transcriptionModel: { ...MODEL, apiKey: " " },
    });
    expect(await findMissingRequirements(true)).toEqual(["transcriptionModel"]);
  });

  it("reports servers that cannot be reached", async () => {
    ipc.checkServerHealthAsync.mockResolvedValue({ isHealthy: false });
    expect(await findMissingRequirements(true)).toEqual(["mcpUnreachable"]);
  });

  it("needs only one working server, which may be the user's own", async () => {
    ipc.listServers.mockResolvedValue([GITHUB, CUSTOM]);
    ipc.checkServerHealthAsync.mockImplementation(async (id: string) => ({
      isHealthy: id === CUSTOM.id,
    }));
    expect(await findMissingRequirements(true)).toEqual([]);
  });

  it("does not wait for a server that hangs when another one works", async () => {
    ipc.listServers.mockResolvedValue([GITHUB, CUSTOM]);
    ipc.checkServerHealthAsync.mockImplementation((id: string) =>
      id === CUSTOM.id ? Promise.resolve({ isHealthy: true }) : new Promise(() => {}),
    );
    expect(await findMissingRequirements(true)).toEqual([]);
  }, 1000);

  it.each([
    ["not-installed", ["claudeCode"]],
    ["not-authenticated", []],
  ])("with Claude Code %s, reports %j", async (state, expected) => {
    ipc.getConfig.mockResolvedValue({
      languageModel: MODEL,
      transcriptionModel: MODEL,
      orchestrationBackend: "local-claude",
    });
    ipc.checkOrchestratorReadiness.mockResolvedValue({ state });
    expect(await findMissingRequirements(true)).toEqual(expected);
  });

  it("does not block when a check itself fails", async () => {
    ipc.getConfig.mockRejectedValue(new Error("read failed"));
    ipc.listServers.mockRejectedValue(new Error("read failed"));
    expect(await findMissingRequirements(true)).toEqual([]);
  });
});
