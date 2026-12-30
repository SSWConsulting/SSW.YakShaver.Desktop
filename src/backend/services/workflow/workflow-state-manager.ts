import { BrowserWindow } from "electron";
import {
  type FailedStagePayload,
  ProgressStage,
  WORKFLOW_STAGE_ORDER,
  type WorkflowState,
  type WorkflowStatus,
  type WorkflowStep,
} from "../../../shared/types/workflow";
import { toErrorInfo } from "../../../shared/utils/app-error";
import { IPC_CHANNELS } from "../../ipc/channels";
import { formatErrorMessage } from "../../utils/error-utils";
import { TelemetryService } from "../telemetry/telemetry-service";
import { type CheckpointData, WorkflowCheckpointService } from "./workflow-checkpoint-service";

interface WorkflowResetOptions {
  silent?: boolean;
}

export class WorkflowStateManager {
  private shaveId: string;
  private state: WorkflowState;
  private telemetryService: TelemetryService;
  private checkpointService: WorkflowCheckpointService;
  private stageStartTimes: Map<string, number> = new Map();

  public constructor(shaveId?: string) {
    this.shaveId = shaveId ?? crypto.randomUUID();
    this.state = this.initiateStates();
    this.telemetryService = TelemetryService.getInstance();
    this.checkpointService = WorkflowCheckpointService.getInstance();
  }

  private initiateStates(): WorkflowState {
    const createStep = (stage: ProgressStage): WorkflowStep => ({
      stage,
      status: "not_started",
    });

    return {
      [ProgressStage.UPLOADING_VIDEO]: createStep(ProgressStage.UPLOADING_VIDEO),
      [ProgressStage.DOWNLOADING_VIDEO]: createStep(ProgressStage.DOWNLOADING_VIDEO),
      [ProgressStage.CONVERTING_AUDIO]: createStep(ProgressStage.CONVERTING_AUDIO),
      [ProgressStage.TRANSCRIBING]: createStep(ProgressStage.TRANSCRIBING),
      [ProgressStage.OPTIMIZING_TRANSCRIPT]: createStep(ProgressStage.OPTIMIZING_TRANSCRIPT),
      [ProgressStage.ANALYZING_TRANSCRIPT]: createStep(ProgressStage.ANALYZING_TRANSCRIPT),
      [ProgressStage.SELECTING_PROMPT]: createStep(ProgressStage.SELECTING_PROMPT),
      [ProgressStage.EXECUTING_TASK]: createStep(ProgressStage.EXECUTING_TASK),
      [ProgressStage.UPDATING_METADATA]: createStep(ProgressStage.UPDATING_METADATA),
    };
  }

  public getState(): WorkflowState {
    return JSON.parse(JSON.stringify(this.state));
  }

  public getStepState(stageKey: keyof WorkflowState): WorkflowStep {
    return this.state[stageKey];
  }

  public getWorkflowId(): string {
    return this.shaveId;
  }

  public reset({ silent = false }: WorkflowResetOptions = {}) {
    this.state = this.initiateStates();
    this.checkpointService.clearAll(this.shaveId);
    if (!silent) {
      this.broadcast();
    }
  }

  /**
   * Prepare a failed upload for a retry that keeps the work item: only the video stages run again.
   */
  public prepareUploadOnlyRetry(): boolean {
    if (this.state[ProgressStage.UPLOADING_VIDEO].status !== "failed") return false;

    for (const stage of [ProgressStage.UPLOADING_VIDEO, ProgressStage.UPDATING_METADATA]) {
      this.state[stage] = { stage, status: "not_started" };
    }
    this.broadcast();
    return true;
  }

  /**
   * Prepare a stage for retry by resetting it and all subsequent stages.
   */
  public prepareStageForRetry(stageKey: keyof WorkflowState): boolean {
    if (this.state[stageKey].status !== "failed") return false;

    const stageIndex = WORKFLOW_STAGE_ORDER.indexOf(stageKey);
    if (stageIndex === -1) {
      return false;
    }

    // Reset current and all subsequent stages to "not_started"
    for (let i = stageIndex; i < WORKFLOW_STAGE_ORDER.length; i++) {
      const key = WORKFLOW_STAGE_ORDER[i];
      // Keep prior stages as completed, reset current and later ones
      if (this.state[key].status !== "skipped") {
        this.state[key] = {
          ...this.state[key],
          status: "not_started",
          payload: undefined,
        };
      }
    }

    this.telemetryService.trackEvent({
      name: "WorkflowStageRetryInitiated",
      properties: {
        workflowId: this.shaveId,
        stage: stageKey as string,
      },
    });

    this.broadcast();
    return true;
  }

  /**
   * Create a checkpoint for a stage with its data.
   */
  public createCheckpoint(stageKey: keyof WorkflowState, data: CheckpointData): void {
    this.checkpointService.createCheckpoint(this.shaveId, stageKey, data);
  }

  /**
   * Get checkpoint data for a stage.
   */
  public getCheckpoint(stageKey: keyof WorkflowState): CheckpointData | undefined {
    return this.checkpointService.getCheckpoint(this.shaveId, stageKey);
  }

  /**
   * Get all checkpoints for this workflow.
   */
  public getAllCheckpoints(): Map<keyof WorkflowState, CheckpointData> {
    return this.checkpointService.getAllCheckpoints(this.shaveId);
  }

  /**
   * Clear all checkpoints and retry counts for this workflow.
   */
  public clearAllCheckpoints(): void {
    this.checkpointService.clearAll(this.shaveId);
  }

  /**
   * Get all failed stages that can be retried.
   */
  public getRetryableFailedStages(): Array<{
    stage: keyof WorkflowState;
    lastError?: string;
  }> {
    const failed: Array<{
      stage: keyof WorkflowState;
      lastError?: string;
    }> = [];

    for (const stage of WORKFLOW_STAGE_ORDER) {
      const stepState = this.getStepState(stage);
      if (stepState.status === "failed") {
        let lastError: string | undefined;
        if (stepState.payload) {
          try {
            lastError = (JSON.parse(stepState.payload) as { error?: string }).error;
          } catch {
            lastError = stepState.payload;
          }
        }
        failed.push({
          stage,
          lastError,
        });
      }
    }

    return failed;
  }

  /**
   * Start a specific stage in the workflow.
   * Sets status to 'in_progress' and records start time.
   */
  public startStage(stageKey: keyof WorkflowState) {
    const startTime = Date.now();
    this.stageStartTimes.set(stageKey as string, startTime);

    this.state[stageKey] = {
      ...this.state[stageKey],
      status: "in_progress",
      createdAt: startTime,
    };

    this.telemetryService.trackWorkflowStage({
      workflowId: this.shaveId,
      stage: stageKey as string,
      status: "started",
    });

    this.broadcast();
  }

  /**
   * Complete a specific stage in the workflow.
   * Sets status to 'completed' and attaches payload.
   */
  public completeStage(stageKey: keyof WorkflowState, payload?: unknown) {
    const startTime = this.stageStartTimes.get(stageKey as string);
    const duration = startTime ? Date.now() - startTime : undefined;

    this.state[stageKey] = {
      ...this.state[stageKey],
      status: "completed",
      payload: payload ? JSON.stringify(payload) : undefined,
    };

    this.telemetryService.trackWorkflowStage({
      workflowId: this.shaveId,
      stage: stageKey as string,
      status: "completed",
      duration,
    });

    this.broadcast();
  }

  public skipStage(stageKey: keyof WorkflowState) {
    const startTime = this.stageStartTimes.get(stageKey as string);
    const duration = startTime ? Date.now() - startTime : undefined;

    this.state[stageKey] = {
      ...this.state[stageKey],
      status: "skipped",
    };

    this.telemetryService.trackWorkflowStage({
      workflowId: this.shaveId,
      stage: stageKey as string,
      status: "skipped",
      duration,
    });

    this.broadcast();
  }

  /**
   * Fail a specific stage in the workflow.
   *
   * Pass `cancelled` when the user stopped the run themselves (a dialog's Stop button). The stage
   * still ends as "failed" — it is incomplete and retryable, which is what the UI keys off — but
   * the payload records that it was deliberate, so the UI can say "you stopped this" instead of
   * "processing failed", and telemetry logs it as a cancellation rather than an error.
   */
  public failStage(
    stageKey: keyof WorkflowState,
    error: unknown,
    { cancelled = false }: { cancelled?: boolean } = {},
  ) {
    const errorMessage = formatErrorMessage(error);
    const startTime = this.stageStartTimes.get(stageKey as string);
    const duration = startTime ? Date.now() - startTime : undefined;

    this.state[stageKey] = {
      ...this.state[stageKey],
      status: "failed",
      payload: JSON.stringify({
        ...toErrorInfo(error),
        ...(cancelled ? { cancelled: true } : {}),
      } satisfies FailedStagePayload),
    };

    this.telemetryService.trackWorkflowStage({
      workflowId: this.shaveId,
      stage: stageKey as string,
      status: cancelled ? "cancelled" : "failed",
      duration,
      error: errorMessage,
    });

    // A user-initiated stop is not a fault, so it is never reported as an error.
    if (!cancelled) {
      this.telemetryService.trackError({
        error: error instanceof Error ? error : new Error(errorMessage),
        context: `workflow_stage_${stageKey as string}`,
        workflowId: this.shaveId,
        additionalProperties: {
          stage: stageKey as string,
          duration: duration?.toString() ?? "unknown",
        },
      });
    }

    this.broadcast();
  }

  // Append the payload and optionally status of a specific stage.
  public updateStagePayload(
    stageKey: keyof WorkflowState,
    payload?: unknown,
    WorkflowStatus?: WorkflowStatus,
  ) {
    this.state[stageKey] = {
      ...this.state[stageKey],
      payload: JSON.stringify(payload),
      status: WorkflowStatus ?? this.state[stageKey].status,
    };
    this.broadcast();
  }

  private broadcast() {
    // Send a copy to avoid mutation issues if any
    const stateToSend = this.getState();

    BrowserWindow.getAllWindows()
      .filter((win) => !win.isDestroyed())
      .forEach((win) => {
        win.webContents.send(IPC_CHANNELS.WORKFLOW_PROGRESS_NEO, {
          shaveId: this.shaveId,
          state: stateToSend,
        });
      });
  }
}
