import {
  ProgressStage,
  WORKFLOW_STAGE_ORDER,
  type WorkflowState,
  type WorkflowStatus,
} from "@shared/types/workflow";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageCache } from "../lib/page-cache";
import { type Shave, ShaveStatus } from "../types";
import { HomePage } from "./HomePage";

// #591: MyShaves (HomePage) fetches the shave list once on mount but never
// re-fetches when a shave finishes processing elsewhere in the app. This test
// drives the same workflow.onProgressNeo event useShaveManager listens to and
// asserts HomePage picks up the resulting status change without a manual
// refresh/remount.
const { onProgressNeo, progressCallbacks, getAll, listServers } = vi.hoisted(() => {
  const callbacks: ((data: unknown) => void)[] = [];
  return {
    progressCallbacks: callbacks,
    onProgressNeo: vi.fn((cb: (data: unknown) => void) => {
      callbacks.push(cb);
      return () => {
        const idx = callbacks.indexOf(cb);
        if (idx !== -1) callbacks.splice(idx, 1);
      };
    }),
    getAll: vi.fn(),
    listServers: vi.fn(),
  };
});

vi.mock("@/services/ipc-client", () => ({
  ipcClient: {
    workflow: { onProgressNeo },
    shave: { getAll },
    mcp: { listServers },
  },
}));

function buildState(overrides: Partial<Record<ProgressStage, WorkflowStatus>>): WorkflowState {
  const state = {} as WorkflowState;
  for (const stage of WORKFLOW_STAGE_ORDER) {
    const progressStage = stage as ProgressStage;
    state[stage] = { stage: progressStage, status: overrides[progressStage] ?? "not_started" };
  }
  return state;
}

function completedRun(finalOutput: string): WorkflowState {
  const state = buildState({
    [ProgressStage.UPLOADING_VIDEO]: "completed",
    [ProgressStage.DOWNLOADING_VIDEO]: "skipped",
    [ProgressStage.CONVERTING_AUDIO]: "completed",
    [ProgressStage.TRANSCRIBING]: "completed",
    [ProgressStage.OPTIMIZING_TRANSCRIPT]: "completed",
    [ProgressStage.ANALYZING_TRANSCRIPT]: "completed",
    [ProgressStage.SELECTING_PROMPT]: "completed",
    [ProgressStage.EXECUTING_TASK]: "completed",
    [ProgressStage.UPDATING_METADATA]: "completed",
  });
  state.executing_task = {
    stage: ProgressStage.EXECUTING_TASK,
    status: "completed",
    payload: JSON.stringify({ finalOutput }),
  };
  return state;
}

function emit(state: WorkflowState) {
  act(() => {
    for (const cb of progressCallbacks) {
      cb({ shaveId: "shave-1", state });
    }
  });
}

function makeShave(overrides: Partial<Shave>): Shave {
  return {
    id: "shave-1",
    clientOrigin: null,
    title: "Untitled",
    shaveStatus: ShaveStatus.Processing,
    projectName: null,
    workItemUrl: null,
    videoEmbedUrl: null,
    portalWorkItemId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function deferredGetAllResult(data: Shave[]) {
  let resolve!: (value: { success: true; data: Shave[] }) => void;
  const promise = new Promise<{ success: true; data: Shave[] }>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return {
    promise,
    resolve: () => resolve({ success: true, data }),
  };
}

function deferredGetAllFailure(error: string) {
  let resolve!: (value: { success: false; error: string }) => void;
  const promise = new Promise<{ success: false; error: string }>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return {
    promise,
    resolve: () => resolve({ success: false, error }),
  };
}

describe("HomePage (#591 MyShaves re-render on shave completion)", () => {
  beforeEach(() => {
    pageCache.shaves = null;
    progressCallbacks.length = 0;
    getAll.mockReset();
    listServers.mockReset();
    listServers.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("re-fetches and re-renders the shave list when a shave finishes processing", async () => {
    getAll.mockResolvedValueOnce({
      success: true,
      data: [makeShave({})],
    });

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    await screen.findByText("Untitled");
    expect(screen.getByText(ShaveStatus.Processing)).toBeInTheDocument();
    expect(getAll).toHaveBeenCalledTimes(1);

    // The shave finishes processing elsewhere (e.g. useShaveManager persists the
    // final output). Simulate the subsequent DB state HomePage should reflect.
    getAll.mockResolvedValueOnce({
      success: true,
      data: [
        makeShave({
          title: "My Finished Work Item",
          shaveStatus: ShaveStatus.Completed,
          workItemUrl: "https://example.com/work-item/1",
        }),
      ],
    });

    emit(completedRun(JSON.stringify({ Status: "success", Title: "My Finished Work Item" })));

    // HomePage should re-fetch and re-render with the completed shave without
    // requiring a manual refresh or remount.
    await waitFor(() => expect(getAll).toHaveBeenCalledTimes(2));
    await screen.findByText("My Finished Work Item");
    expect(screen.getByText(ShaveStatus.Completed)).toBeInTheDocument();
  });

  it("coalesces a burst of progress events into two re-fetches", async () => {
    getAll.mockResolvedValue({ success: true, data: [makeShave({})] });
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    await screen.findByText("Untitled");

    vi.useFakeTimers();
    try {
      for (let i = 0; i < 20; i++) {
        emit(completedRun("{}"));
      }
      expect(getAll).toHaveBeenCalledTimes(2);

      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(getAll).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the last list at once when the page is opened again, then refreshes it", async () => {
    pageCache.shaves = [makeShave({ title: "Cached Shave" })];
    getAll.mockResolvedValueOnce({ success: true, data: [makeShave({ title: "Fresh Shave" })] });

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Cached Shave")).toBeInTheDocument();
    await screen.findByText("Fresh Shave");
    expect(screen.queryByText("Cached Shave")).not.toBeInTheDocument();
  });

  it("still reports a failed load when the page is opened again", async () => {
    pageCache.shaves = [makeShave({ title: "Cached Shave" })];
    getAll.mockResolvedValueOnce({ success: false, error: "Database unavailable" });

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    await screen.findByText("Something went wrong loading your shaves.");
  });

  it("runs one progress re-fetch at a time, and none after leaving the page", async () => {
    getAll.mockResolvedValueOnce({ success: true, data: [makeShave({})] });
    const { unmount } = render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    await screen.findByText("Untitled");

    vi.useFakeTimers();
    try {
      const slowRefresh = deferredGetAllResult([makeShave({})]);
      const secondRefresh = deferredGetAllResult([makeShave({})]);
      getAll.mockReturnValueOnce(slowRefresh.promise).mockReturnValueOnce(secondRefresh.promise);

      emit(completedRun("{}"));
      emit(completedRun("{}"));
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(getAll).toHaveBeenCalledTimes(2);

      slowRefresh.resolve();
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(getAll).toHaveBeenCalledTimes(3);

      emit(completedRun("{}"));
      unmount();
      secondRefresh.resolve();
      await vi.advanceTimersByTimeAsync(5000);
      expect(getAll).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not let an older load overwrite a newer background refresh", async () => {
    const staleLoad = deferredGetAllResult([
      makeShave({ title: "Stale Result", shaveStatus: ShaveStatus.Processing }),
    ]);
    const freshRefresh = deferredGetAllResult([
      makeShave({ title: "Fresh Result", shaveStatus: ShaveStatus.Completed }),
    ]);
    getAll.mockReturnValueOnce(staleLoad.promise);
    getAll.mockReturnValueOnce(freshRefresh.promise);

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    emit(completedRun(JSON.stringify({ Status: "success", Title: "Fresh Result" })));

    await waitFor(() => expect(getAll).toHaveBeenCalledTimes(2));

    await act(async () => {
      freshRefresh.resolve();
    });

    await act(async () => {
      staleLoad.resolve();
    });

    expect(await screen.findByText("Fresh Result")).toBeInTheDocument();
    expect(screen.queryByText("Stale Result")).not.toBeInTheDocument();
  });

  it("keeps an initial foreground load result when a newer background refresh fails", async () => {
    const initialLoad = deferredGetAllResult([makeShave({ title: "Loaded Shave" })]);
    const failedBackgroundRefresh = deferredGetAllFailure("Background refresh failed");
    getAll.mockReturnValueOnce(initialLoad.promise);
    getAll.mockReturnValueOnce(failedBackgroundRefresh.promise);

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    emit(completedRun(JSON.stringify({ Status: "success", Title: "Loaded Shave" })));

    await waitFor(() => expect(getAll).toHaveBeenCalledTimes(2));

    await act(async () => {
      failedBackgroundRefresh.resolve();
    });
    await act(async () => {
      initialLoad.resolve();
    });

    await screen.findByText("Loaded Shave");
    expect(screen.queryByText("Something went wrong loading your shaves.")).not.toBeInTheDocument();
  });
});
