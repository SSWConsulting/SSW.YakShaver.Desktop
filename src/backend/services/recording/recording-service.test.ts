import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// recording-service.ts imports electron + ../../index purely for source listing;
// none of that is exercised by the timer path, so stub them so the module loads
// in the node test environment.
vi.mock("electron", () => ({
  desktopCapturer: { getSources: vi.fn() },
  systemPreferences: { getMediaAccessStatus: vi.fn() },
}));
vi.mock("../../index", () => ({ getMainWindow: vi.fn() }));

import { desktopCapturer, systemPreferences } from "electron";
import { RecordingService } from "./recording-service";

describe("RecordingService timer (#870)", () => {
  let service: RecordingService;
  let ticks: number[];

  beforeEach(() => {
    vi.useFakeTimers();
    service = RecordingService.getInstance();
    ticks = [];
    service.on("recording-time-update", (t: number) => ticks.push(t));
  });

  afterEach(async () => {
    service.removeAllListeners("recording-time-update");
    await service.cleanupAllTempFiles(); // stops the timer
    vi.useRealTimers();
  });

  it("emits 0 immediately so the control bar shows a value at t=0", () => {
    service.startRecordingTimer();
    expect(ticks).toEqual([0]);
  });

  it("increments once per second after the immediate 0", () => {
    service.startRecordingTimer();
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(1000);
    expect(ticks).toEqual([0, 1, 2, 3]);
  });

  it("stops emitting once the recording is stopped/cleaned up", async () => {
    service.startRecordingTimer();
    vi.advanceTimersByTime(2000);
    expect(ticks).toEqual([0, 1, 2]);

    await service.cleanupAllTempFiles();
    vi.advanceTimersByTime(5000);
    expect(ticks).toEqual([0, 1, 2]); // no further ticks after stop
  });

  it("reports live elapsed seconds while running and null when stopped (#870 handshake)", async () => {
    expect(service.getCurrentElapsedSeconds()).toBeNull();

    service.startRecordingTimer();
    expect(service.getCurrentElapsedSeconds()).toBe(0);

    vi.advanceTimersByTime(3000);
    expect(service.getCurrentElapsedSeconds()).toBe(3);

    await service.cleanupAllTempFiles();
    expect(service.getCurrentElapsedSeconds()).toBeNull();
  });

  it("restarts cleanly from 0 on a subsequent recording", async () => {
    service.startRecordingTimer();
    vi.advanceTimersByTime(2000);
    await service.cleanupAllTempFiles(); // stop the first recording
    vi.advanceTimersByTime(2000); // stopped: no ticks

    service.startRecordingTimer(); // second recording re-emits an immediate 0
    vi.advanceTimersByTime(1000);
    expect(ticks).toEqual([0, 1, 2, 0, 1]);
  });
});

describe("RecordingService source capture cost", () => {
  beforeEach(() => {
    vi.mocked(desktopCapturer.getSources).mockReset().mockResolvedValue([]);
  });

  it("captures only screens, at card size, for the picker", async () => {
    await RecordingService.getInstance().listSources();

    expect(desktopCapturer.getSources).toHaveBeenCalledWith({
      types: ["screen"],
      thumbnailSize: { width: 960, height: 540 },
    });
  });

  it("does not capture thumbnails when starting a recording", async () => {
    await RecordingService.getInstance().handleStartRecording();

    expect(desktopCapturer.getSources).toHaveBeenCalledWith(
      expect.objectContaining({ thumbnailSize: { width: 0, height: 0 } }),
    );
  });
});

describe("RecordingService error codes", () => {
  it("reports a missing macOS screen permission by code", async () => {
    vi.stubGlobal("process", { ...process, platform: "darwin" });
    vi.mocked(systemPreferences.getMediaAccessStatus).mockReturnValue("denied");
    try {
      await expect(RecordingService.getInstance().listSources()).rejects.toMatchObject({
        code: "recording.permissionDenied",
        message: "MacOS - Permission required to record screen.",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reports that nothing was recorded", async () => {
    await expect(
      RecordingService.getInstance().handleStopRecording(new Uint8Array()),
    ).resolves.toEqual({
      success: false,
      error: "No video data provided",
      errorCode: "recording.noVideoData",
    });
  });

  it("saves a recording that ends with an empty track fragment so that ffmpeg can open it", async () => {
    // moof > traf > trun with 0 samples
    const recording = Buffer.from(
      "000000206d6f6f660000001874726166000000107472756e0000000000000000",
      "hex",
    );
    const service = RecordingService.getInstance();

    const result = await service.handleStopRecording(new Uint8Array(recording));

    const saved = await readFile(result.filePath ?? "");
    await service.cleanupTempFile(result.filePath ?? "");
    expect(saved.toString("latin1", 12, 16)).toBe("free");
    expect(saved).toHaveLength(recording.length);
  });
});
