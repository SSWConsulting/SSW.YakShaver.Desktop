import type { VideoUploadResult } from "../auth/types";
import type {
  IBacklogOrchestrator,
  ManualLoopOptions,
  MCPLoopResult,
} from "../mcp/backlog-orchestrator";

/**
 * Runs the Executing Task loop with a time limit (#698), so a stuck LLM or tool round-trip fails
 * the stage with `terminationReason: "timeout"` instead of leaving the UI spinning.
 *
 * - The limit covers the agent's own work. Time spent waiting for the user to answer an approval
 *   dialog does not count: the orchestrator wraps those waits in `options.waitForUser`.
 * - `options.signal` lets the caller stop the run early, which ends it as "cancelled".
 * - On timeout or stop the `signal` is aborted. `LocalClaudeOrchestrator` kills its child process and
 *   `MCPOrchestrator` stops before its next model turn or tool call.
 * - Steps can still arrive after the run has ended: from a call in flight at the timeout, or as
 *   buffered output of a stopped Claude Code. They are dropped here, because they would set the
 *   finished stage back to "in_progress", and a retry of the same shave uses the same stage.
 */
export async function runManualLoopWithTimeout(
  orchestrator: IBacklogOrchestrator,
  videoTranscription: string,
  videoUploadResult: VideoUploadResult | undefined,
  options: ManualLoopOptions | undefined,
  timeoutMs: number,
): Promise<MCPLoopResult> {
  const controller = new AbortController();
  const { signal } = controller;

  let timer: NodeJS.Timeout | undefined;
  let remainingMs = timeoutMs;
  let resumedAt = 0;
  let hasEnded = false;

  const pauseTimer = () => {
    clearTimeout(timer);
    remainingMs -= Date.now() - resumedAt;
  };

  const callerSignal = options?.signal;
  const onCallerStop = () => controller.abort();

  const endedEarly = new Promise<MCPLoopResult>((resolve) => {
    signal.addEventListener("abort", () => {
      if (!callerSignal?.aborted) {
        const timeoutSeconds = Math.round(timeoutMs / 1000);
        console.warn(
          `[ProcessVideo] Executing Task timed out after ${timeoutSeconds}s — failing the stage.`,
        );
      }
      resolve({
        text: "",
        backlogActionSucceeded: false,
        artifacts: [],
        terminationReason: callerSignal?.aborted ? "cancelled" : "timeout",
      });
    });
  });

  const resumeTimer = () => {
    if (hasEnded || signal.aborted) return;
    resumedAt = Date.now();
    timer = setTimeout(() => controller.abort(), Math.max(0, remainingMs));
  };

  const waitForUser = async <T>(ask: () => Promise<T>): Promise<T> => {
    pauseTimer();
    try {
      return await ask();
    } finally {
      resumeTimer();
    }
  };

  resumeTimer();
  callerSignal?.addEventListener("abort", onCallerStop);
  if (callerSignal?.aborted) onCallerStop();
  try {
    return await Promise.race([
      orchestrator.manualLoopAsync(videoTranscription, videoUploadResult, {
        ...options,
        onStep: (step) => {
          if (!hasEnded && !signal.aborted) options?.onStep?.(step);
        },
        signal,
        waitForUser,
      }),
      endedEarly,
    ]);
  } finally {
    hasEnded = true;
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerStop);
  }
}
