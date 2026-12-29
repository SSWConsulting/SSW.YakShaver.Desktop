import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sdkLoaded: vi.fn(),
  start: vi.fn(),
  dispose: vi.fn(),
  getSettingsAsync: vi.fn(),
  updateSettingsAsync: vi.fn(),
}));

vi.mock("electron", () => ({ app: { getVersion: () => "1.0.0" } }));
vi.mock("../../config/env", () => ({
  config: { appInsightsConnectionString: () => "InstrumentationKey=test" },
}));
vi.mock("../storage/telemetry-storage", () => ({
  TelemetryStorage: {
    getInstance: () => ({
      getSettingsAsync: mocks.getSettingsAsync,
      updateSettingsAsync: mocks.updateSettingsAsync,
    }),
  },
}));
vi.mock("applicationinsights", () => {
  mocks.sdkLoaded();
  const chain: Record<string, unknown> = new Proxy(
    {},
    { get: (_target, name) => (name === "start" ? mocks.start : () => chain) },
  );
  return {
    setup: () => chain,
    dispose: mocks.dispose,
    defaultClient: {
      context: { tags: {}, keys: { applicationVersion: "version", userId: "user" } },
      flush: vi.fn(),
    },
  };
});

async function createService() {
  const { TelemetryService } = await import("./telemetry-service");
  return TelemetryService.getInstance();
}

describe("TelemetryService SDK loading", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.updateSettingsAsync.mockImplementation(async (settings) => settings);
  });

  it("does not load the SDK without consent", async () => {
    mocks.getSettingsAsync.mockResolvedValue({ consentStatus: "denied" });
    const service = await createService();
    await service.initializeAsync();
    expect(mocks.sdkLoaded).not.toHaveBeenCalled();
  });

  it("starts the SDK once when consent is given around the delayed initialization", async () => {
    mocks.getSettingsAsync.mockResolvedValue({ consentStatus: "granted" });
    const service = await createService();
    await Promise.all([
      service.updateSettingsAsync({ consentStatus: "granted" }),
      service.initializeAsync(),
    ]);
    await service.initializeAsync();
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });

  it("does not start the SDK when consent is withdrawn while it is loading", async () => {
    mocks.getSettingsAsync.mockResolvedValue({ consentStatus: "granted" });
    const service = await createService();
    const granted = service.updateSettingsAsync({ consentStatus: "granted" });
    await Promise.resolve();
    await service.updateSettingsAsync({ consentStatus: "denied" });
    await granted;
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it("disposes the SDK when consent is withdrawn later", async () => {
    mocks.getSettingsAsync.mockResolvedValue({ consentStatus: "granted" });
    const service = await createService();
    await service.initializeAsync();
    await service.updateSettingsAsync({ consentStatus: "denied" });
    expect(mocks.dispose).toHaveBeenCalledTimes(1);
  });
});
