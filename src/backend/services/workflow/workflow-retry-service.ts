import fs from "node:fs";
import type { ErrorCodeFields } from "../../../shared/types/backend-message";
import {
  WORKFLOW_STAGE_ORDER,
  ProgressStage as WorkflowProgressStage,
  type WorkflowState,
} from "../../../shared/types/workflow";
import { AppError, toErrorInfo } from "../../../shared/utils/app-error";
import { formatAndReportError } from "../../utils/error-utils";
import type { VideoUploadResult } from "../auth/types";
import type { YouTubeClient } from "../auth/youtube-client";
import { ShaveService } from "../shave/shave-service";
import type { YouTubeDownloadService } from "../video/youtube-service";
import type { CheckpointData } from "./workflow-checkpoint-service";
import type { WorkflowStateManager } from "./workflow-state-manager";
import { applyUploadStageOutcome } from "./youtube-stage-decisions";

export type VideoProcessingContext = {
  filePath: string;
  youtubeResult: VideoUploadResult;
  shaveId?: string;
  shaveAutoApprove?: boolean;
  /**
   * Optional user-supplied override for the Executing Task prompt, used when retrying after a
   * failure (e.g. a timeout, #698) so the user can steer the retry instead of repeating the same
   * run that got stuck. Only consumed by the EXECUTING_TASK stage.
   */
  customPrompt?: string;
};

export interface RetryResult extends ErrorCodeFields {
  success: boolean;
  youtubeResult?: VideoUploadResult;
  mcpResult?: string | undefined;
  error?: string;
  workflowId?: string;
}

export interface WorkflowRetryDeps {
  youtube: YouTubeClient;
  youtubeDownloadService: YouTubeDownloadService;
  processVideoSource: (
    ctx: VideoProcessingContext,
    wm: WorkflowStateManager,
    startFromStage?: keyof WorkflowState,
  ) => Promise<RetryResult>;
  trackTempFile: (path: string, shaveId?: string) => void;
  getLastVideoFilePath: () => string | undefined;
  getOrCreateWorkflowManager: (shaveId: string) => WorkflowStateManager;
}

/**
 * Resolve checkpoint data for a stage by merging data from all prior stage
 * checkpoints. This ensures retry handlers always have access to outputs from
 * earlier stages (e.g. youtubeResult, mp3FilePath) even if the current stage's
 * checkpoint doesn't explicitly store them.
 */
export function resolveCheckpointData(
  workflowManager: WorkflowStateManager,
  stage: keyof WorkflowState,
): CheckpointData {
  const allCheckpoints = workflowManager.getAllCheckpoints();
  const merged: CheckpointData = {};

  for (const s of WORKFLOW_STAGE_ORDER) {
    const cp = allCheckpoints.get(s);
    if (cp) {
      Object.assign(merged, cp);
    }
    if (s === stage) break;
  }

  return merged;
}

/**
 * Defines which checkpoint fields each stage requires from prior stages.
 * Used to validate checkpoint completeness before resuming from a failed stage.
 */
const STAGE_REQUIRED_INPUTS: Partial<Record<keyof WorkflowState, (keyof CheckpointData)[]>> = {
  [WorkflowProgressStage.TRANSCRIBING]: ["mp3FilePath"],
  [WorkflowProgressStage.OPTIMIZING_TRANSCRIPT]: ["transcript", "transcriptText"],
  [WorkflowProgressStage.ANALYZING_TRANSCRIPT]: ["transcript", "transcriptText"],
  [WorkflowProgressStage.SELECTING_PROMPT]: ["transcriptText", "intermediateOutput"],
  [WorkflowProgressStage.EXECUTING_TASK]: ["transcriptText"],
  [WorkflowProgressStage.UPDATING_METADATA]: ["mcpResult"],
};

/**
 * Validate that merged checkpoint data contains all required inputs for a stage.
 * Returns the list of missing fields.
 */
export function validateCheckpointData(
  stage: keyof WorkflowState,
  data: CheckpointData,
): { valid: boolean; missing: string[] } {
  const required = STAGE_REQUIRED_INPUTS[stage] ?? [];
  const missing = required.filter((key) => data[key] == null);

  return { valid: missing.length === 0, missing };
}

/** What a failed upload runs again once the work item exists. */
const UPLOAD_ONLY_STAGES = [
  WorkflowProgressStage.UPLOADING_VIDEO,
  WorkflowProgressStage.UPDATING_METADATA,
] as const;

export class WorkflowRetryService {
  constructor(private deps: WorkflowRetryDeps) {}

  async retryFromStage(
    stage: keyof WorkflowState,
    shaveId?: string,
    customPrompt?: string,
  ): Promise<RetryResult> {
    if (!shaveId) {
      return { success: false, error: "Shave ID is required for retry" };
    }

    const workflowManager = this.deps.getOrCreateWorkflowManager(shaveId);

    // Running every stage again would file a work item that already exists a second time.
    const uploadOnly =
      stage === WorkflowProgressStage.UPLOADING_VIDEO &&
      workflowManager.getStepState(WorkflowProgressStage.EXECUTING_TASK).status === "completed";

    const canProceed = workflowManager.prepareStageForRetry(
      stage,
      uploadOnly ? UPLOAD_ONLY_STAGES : undefined,
    );
    if (!canProceed) {
      return {
        success: false,
        ...toErrorInfo(new AppError("workflow.cannotRetryStage", { stage })),
      };
    }

    const checkpoint = resolveCheckpointData(workflowManager, stage);

    switch (stage) {
      case "uploading_video":
        return this.retryUploadingVideo(workflowManager, checkpoint, shaveId, uploadOnly);
      case "downloading_video":
        return this.retryDownloadingVideo(workflowManager, checkpoint, shaveId);
      default:
        return this.retryFromMiddleStage(workflowManager, checkpoint, stage, shaveId, customPrompt);
    }
  }

  private async retryUploadingVideo(
    workflowManager: WorkflowStateManager,
    checkpoint: CheckpointData,
    shaveId: string,
    uploadOnly: boolean,
  ): Promise<RetryResult> {
    try {
      workflowManager.startStage(WorkflowProgressStage.UPLOADING_VIDEO);

      const filePath = checkpoint.filePath || this.deps.getLastVideoFilePath();
      if (!filePath || !fs.existsSync(filePath)) {
        throw new AppError("video.originalFileMissing");
      }

      let duration: number | undefined;
      try {
        const shaveService = ShaveService.getInstance();
        const videoSource = shaveService.getShaveVideoSourceInfo(shaveId);
        duration = videoSource?.durationSeconds ?? undefined;
      } catch {
        // Duration is optional, continue without it
      }

      const youtubeResult = await this.deps.youtube.uploadVideo(filePath);

      if (youtubeResult.success && youtubeResult.data && duration) {
        youtubeResult.data.duration = duration;
      }

      // #672: route the retry upload through the SAME success-gating helper as the
      // first-run path. uploadVideo() returns { success:false } (without throwing)
      // for the no-YouTube-channel case, so an unconditional completeStage here
      // would re-introduce the #672 "green tick with no link" bug on retry.
      applyUploadStageOutcome(youtubeResult, filePath, workflowManager);
      workflowManager.createCheckpoint(WorkflowProgressStage.UPLOADING_VIDEO, {
        filePath,
        youtubeResult,
      });

      this.deps.trackTempFile(filePath, shaveId);

      return this.deps.processVideoSource(
        { filePath, youtubeResult, shaveId },
        workflowManager,
        uploadOnly ? WorkflowProgressStage.UPDATING_METADATA : undefined,
      );
    } catch (error) {
      formatAndReportError(error, "retry_upload");
      workflowManager.failStage(WorkflowProgressStage.UPLOADING_VIDEO, error);
      // Without a video there is no metadata to update, and the run has its final result.
      if (uploadOnly) workflowManager.skipStage(WorkflowProgressStage.UPDATING_METADATA);
      return { success: false, ...toErrorInfo(error) };
    }
  }

  private async retryDownloadingVideo(
    workflowManager: WorkflowStateManager,
    checkpoint: CheckpointData,
    shaveId: string,
  ): Promise<RetryResult> {
    try {
      workflowManager.startStage(WorkflowProgressStage.DOWNLOADING_VIDEO);

      const downloadUrl = checkpoint.downloadUrl;
      if (!downloadUrl) {
        throw new AppError("video.originalUrlMissing");
      }

      const youtubeResult = await this.deps.youtubeDownloadService.getVideoMetadata(downloadUrl);

      const filePath = await this.deps.youtubeDownloadService.downloadVideoToFile(downloadUrl);
      this.deps.trackTempFile(filePath, shaveId);

      workflowManager.completeStage(WorkflowProgressStage.DOWNLOADING_VIDEO, {
        downloadUrl,
        filePath,
        sourceOrigin: "external",
        uploadResult: youtubeResult,
      });

      workflowManager.createCheckpoint(WorkflowProgressStage.DOWNLOADING_VIDEO, {
        filePath,
        youtubeResult,
        downloadUrl,
      });

      return this.deps.processVideoSource({ filePath, youtubeResult, shaveId }, workflowManager);
    } catch (error) {
      formatAndReportError(error, "retry_download");
      workflowManager.failStage(WorkflowProgressStage.DOWNLOADING_VIDEO, error);
      return { success: false, ...toErrorInfo(error) };
    }
  }

  private async retryFromMiddleStage(
    workflowManager: WorkflowStateManager,
    checkpoint: CheckpointData,
    stage: keyof WorkflowState,
    shaveId: string,
    customPrompt?: string,
  ): Promise<RetryResult> {
    const filePath = checkpoint.filePath || this.deps.getLastVideoFilePath();
    const youtubeResult = checkpoint.youtubeResult;

    // A run that found no project most likely failed because of that, so let the user choose now.
    const startFromStage =
      stage === WorkflowProgressStage.EXECUTING_TASK && !checkpoint.projectDetails
        ? WorkflowProgressStage.SELECTING_PROMPT
        : stage;

    try {
      if (!filePath || !youtubeResult) {
        throw new AppError("workflow.checkpointMissing");
      }

      return await this.deps.processVideoSource(
        { filePath, youtubeResult, shaveId, customPrompt },
        workflowManager,
        startFromStage,
      );
    } catch (error) {
      // The stage was reset to "not_started" for this retry. Fail it again so it stays retryable.
      formatAndReportError(error, "retry_middle_stage");
      workflowManager.failStage(stage, error);
      return { success: false, ...toErrorInfo(error) };
    }
  }
}
