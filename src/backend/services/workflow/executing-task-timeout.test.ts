import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IBacklogOrchestrator } from "../mcp/backlog-orchestrator";
import { runManualLoopWithTimeout } from "./executing-task-timeout";

describe("runManualLoopWithTimeout — #698 wall-clock guard on the Executing Task loop", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves normally when the loop finishes before the timeout", async () => {
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockResolvedValue({
        text: "done",
        backlogActionSucceeded: true,
        artifacts: [{ type: "issue", idOrUrl: "https://example.com/1" }],
        terminationReason: "stop",
      }),
    };

    const result = await runManualLoopWithTimeout(
      orchestrator,
      "transcript",
      undefined,
      {},
      60_000,
    );

    expect(result.backlogActionSucceeded).toBe(true);
    expect(result.terminationReason).toBe("stop");
  });

  it("fails closed with terminationReason 'timeout' when the loop never settles", async () => {
    // A loop that never resolves/rejects — simulates the real bug (#698): a stuck LLM/tool
    // round-trip that hangs forever with no error.
    const hangingLoop = new Promise(() => {});
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockReturnValue(hangingLoop),
    };

    const resultPromise = runManualLoopWithTimeout(
      orchestrator,
      "transcript",
      undefined,
      {},
      5_000,
    );

    await vi.advanceTimersByTimeAsync(5_000);

    const result = await resultPromise;
    expect(result).toEqual({
      text: "",
      backlogActionSucceeded: false,
      artifacts: [],
      terminationReason: "timeout",
    });
  });

  it("passes an AbortSignal to the orchestrator and aborts it on timeout", async () => {
    let capturedSignal: AbortSignal | undefined;
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockImplementation((_transcript, _upload, options) => {
        capturedSignal = options?.signal;
        return new Promise(() => {});
      }),
    };

    const resultPromise = runManualLoopWithTimeout(
      orchestrator,
      "transcript",
      undefined,
      {},
      1_000,
    );

    expect(capturedSignal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1_000);
    await resultPromise;

    expect(capturedSignal?.aborted).toBe(true);
  });

  it("does not report a timeout for a question that is closed after the run has ended", async () => {
    let answer: (() => void) | undefined;
    let signal: AbortSignal | undefined;
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockImplementation(async (_transcript, _upload, options) => {
        signal = options.signal;
        void options.waitForUser(
          () =>
            new Promise<void>((resolve) => {
              answer = resolve;
            }),
        );
        return { text: "", backlogActionSucceeded: false, terminationReason: "unknown" };
      }),
    };

    await runManualLoopWithTimeout(orchestrator, "transcript", undefined, {}, 5_000);
    answer?.();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(signal?.aborted).toBe(false);
  });

  it("ends as cancelled when the caller stops the run, also while a question is open", async () => {
    const stop = new AbortController();
    let signal: AbortSignal | undefined;
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockImplementation((_transcript, _upload, options) => {
        signal = options.signal;
        return options.waitForUser(() => new Promise(() => {}));
      }),
    };

    const resultPromise = runManualLoopWithTimeout(
      orchestrator,
      "transcript",
      undefined,
      { signal: stop.signal },
      5_000,
    );
    stop.abort();

    expect((await resultPromise).terminationReason).toBe("cancelled");
    expect(signal?.aborted).toBe(true);
  });

  it("re-throws non-timeout errors from the loop unchanged", async () => {
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockRejectedValue(new Error("LLM client not initialized")),
    };

    await expect(
      runManualLoopWithTimeout(orchestrator, "transcript", undefined, {}, 5_000),
    ).rejects.toThrow("LLM client not initialized");
  });

  it("drops steps that arrive after the run has ended, such as output of a stopped Claude Code", async () => {
    const onStep = vi.fn();
    let sendLateStep: (() => void) | undefined;
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockImplementation(async (_transcript, _upload, options) => {
        sendLateStep = () => options.onStep({ type: "tool_result", toolName: "late" });
        return { text: "", backlogActionSucceeded: false, terminationReason: "cancelled" };
      }),
    };

    await runManualLoopWithTimeout(orchestrator, "transcript", undefined, { onStep }, 5_000);
    sendLateStep?.();

    expect(onStep).not.toHaveBeenCalled();
  });

  it("drops steps from the abandoned run once the timeout has fired (#698 stale-write guard)", async () => {
    const onStep = vi.fn();
    let lateStep: (() => void) | undefined;
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockImplementation((_transcript, _upload, options) => {
        options.onStep({ type: "start", message: "before the timeout" });
        lateStep = () => options.onStep({ type: "tool_call", toolName: "late" });
        return new Promise(() => {});
      }),
    };

    const resultPromise = runManualLoopWithTimeout(
      orchestrator,
      "transcript",
      undefined,
      { onStep },
      2_000,
    );
    await vi.advanceTimersByTimeAsync(2_000);
    await resultPromise;
    lateStep?.();

    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onStep).toHaveBeenCalledWith({ type: "start", message: "before the timeout" });
  });

  it("does not count time spent waiting for the user, and resumes with the time that was left", async () => {
    let answer: (() => void) | undefined;
    const orchestrator: IBacklogOrchestrator = {
      manualLoopAsync: vi.fn().mockImplementation(async (_transcript, _upload, options) => {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        await options.waitForUser(
          () =>
            new Promise<void>((resolve) => {
              answer = resolve;
            }),
        );
        return new Promise(() => {});
      }),
    };
    const settled = vi.fn();

    const resultPromise = runManualLoopWithTimeout(
      orchestrator,
      "transcript",
      undefined,
      {},
      5_000,
    );
    void resultPromise.then(settled);

    await vi.advanceTimersByTimeAsync(3_000);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(settled).not.toHaveBeenCalled();

    answer?.();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect((await resultPromise).terminationReason).toBe("timeout");
  });
});
