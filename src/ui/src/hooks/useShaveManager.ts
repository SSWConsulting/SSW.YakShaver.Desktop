import type { WorkflowState } from "@shared/types/workflow";
import { parseFinalOutput } from "@shared/utils/final-output";
import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import type {
  CreateShaveData,
  CreateVideoData,
  CreateVideoSourceData,
} from "../../../backend/db/schema";
import { normalizeYouTubeUrl } from "../../../backend/utils/youtube-url-utils";
import { ipcClient } from "../services/ipc-client";
import { ShaveStatus, type VideoUploadOrigin, type VideoUploadResult } from "../types";
import {
  formatErrorMessage,
  isWorkflowReadyForFinalOutput,
  parseWorkflowProgressNeoPayload,
  parseWorkflowStepPayload,
  requiredPostCreationStageFailure,
} from "../utils";

interface ParsedShaveOutput {
  status: ShaveStatus;
  workItemUrl?: string;
}

/**
 * The title is deliberately NOT read from here. The model's final message describes what it
 * believes it filed; the work item itself is the authority, and the backend reconciles the shave
 * title against it once the item exists. Persisting the self-reported title would race with — and
 * overwrite — that authoritative value.
 */
function parseShaveOutput(finalOutput: string): ParsedShaveOutput | null {
  if (!finalOutput) {
    return null;
  }

  try {
    const llmOutput = parseFinalOutput(finalOutput);

    return {
      status:
        llmOutput.Status?.toLowerCase() === "fail" ? ShaveStatus.Failed : ShaveStatus.Completed,
      workItemUrl: llmOutput.URL || undefined,
    };
  } catch (e) {
    console.error("[Shave] Failed to parse finalOutput as JSON:", e);
    throw new Error(
      `Invalid shave output format: Unable to parse LLM response. This prevents saving the shave record. ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(payload: unknown, key: string): string | undefined {
  return isRecord(payload) && typeof payload[key] === "string" ? payload[key] : undefined;
}

function isVideoUploadResult(value: unknown): value is VideoUploadResult {
  return isRecord(value) && typeof value.success === "boolean";
}

function getUploadResult(payload: unknown): VideoUploadResult | undefined {
  return isRecord(payload) && isVideoUploadResult(payload.uploadResult)
    ? payload.uploadResult
    : undefined;
}

function getSourceOrigin(
  payload: unknown,
  uploadResult?: VideoUploadResult,
): VideoUploadOrigin | undefined {
  const sourceOrigin = getStringValue(payload, "sourceOrigin") ?? uploadResult?.origin;
  return sourceOrigin === "upload" || sourceOrigin === "external" ? sourceOrigin : undefined;
}

export function useShaveManager() {
  const processingShavesRef = useRef<Set<string>>(new Set());
  const uploadCompletedKeysRef = useRef<Set<string>>(new Set());
  /** The outcome that was last saved for each shave. */
  const finalUpdatedKeysRef = useRef<Map<string, string>>(new Map());

  /**
   * Check if a video URL already has a shave in the database.
   */
  const checkExistingShave = useCallback(async (videoUrl: string): Promise<string | null> => {
    if (!videoUrl) return null;

    try {
      // Normalize the URL (especially for YouTube links)
      const normalizedUrl = normalizeYouTubeUrl(videoUrl);
      if (!normalizedUrl) return null;

      // Check if a shave exists with this URL
      const result = await ipcClient.shave.findByVideoUrl(normalizedUrl);

      if (result.success && result.data) {
        return result.data.id;
      }

      return null;
    } catch (error) {
      console.error("[Shave] Error checking for existing shave:", error);
      return null;
    }
  }, []);

  /**
   * Save a recording with video file metadata and shave information
   */
  const saveRecording = useCallback(
    async (
      shaveData: CreateShaveData,
      recordingFile?: CreateVideoData,
      videoSource?: CreateVideoSourceData,
    ) => {
      try {
        const result = await ipcClient.shave.create(shaveData, recordingFile, videoSource);
        if (!result.success) {
          return result;
        }

        toast.success(i18n.t("home:shave.saved"), {
          description: i18n.t("home:shave.savedDescription"),
        });
        return result;
      } catch (error) {
        console.error("[Shave] Failed to save recording:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return { success: false, error: errorMessage };
      }
    },
    [],
  );

  const handleWorkflowProgressNeo = useCallback(async (shaveId: string, state: WorkflowState) => {
    // The run is going (again), so save its outcome even if it is the same as last time. This comes
    // before the first `await`, so that the next update cannot overtake it.
    if (!isWorkflowReadyForFinalOutput(state)) finalUpdatedKeysRef.current.delete(shaveId);

    const hasProcessingStarted =
      state.uploading_video.status === "in_progress" ||
      state.downloading_video.status === "in_progress";

    if (hasProcessingStarted && !processingShavesRef.current.has(shaveId)) {
      processingShavesRef.current.add(shaveId);

      try {
        const shave = await ipcClient.shave.getById(shaveId);
        if (shave?.success && shave.data && shave.data.shaveStatus === ShaveStatus.Pending) {
          await ipcClient.shave.update(shaveId, {
            shaveStatus: ShaveStatus.Processing,
          });
        }
      } catch (err) {
        console.error("[Shave] Error updating shave status to Processing (by id):", err);
      }
    }

    const uploadPayload = parseWorkflowStepPayload(state.uploading_video);
    const downloadPayload = parseWorkflowStepPayload(state.downloading_video);
    const uploadResult = getUploadResult(uploadPayload) ?? getUploadResult(downloadPayload);
    const sourceOrigin =
      getSourceOrigin(uploadPayload, uploadResult) ??
      getSourceOrigin(downloadPayload, uploadResult);
    const uploadCompleted =
      state.uploading_video.status === "completed" ||
      state.downloading_video.status === "completed";

    if (uploadCompleted && uploadResult?.data && sourceOrigin) {
      const uploadCompletedKey = `${shaveId}:${sourceOrigin}:${uploadResult.data.url}`;

      if (!uploadCompletedKeysRef.current.has(uploadCompletedKey)) {
        uploadCompletedKeysRef.current.add(uploadCompletedKey);

        if (sourceOrigin === "external") {
          try {
            await ipcClient.shave.attachVideoSource(shaveId, {
              title: uploadResult.data.title,
              sourceUrl: uploadResult.data.url,
              // Use -1 to explicitly indicate unknown duration
              durationSeconds: uploadResult.data.duration ?? -1,
            });
          } catch (err) {
            console.error("[Shave] Error attaching external video file to shave:", err);
          }
        } else {
          try {
            await ipcClient.shave.update(shaveId, {
              videoEmbedUrl: uploadResult.data.url,
            });
          } catch (err) {
            console.error("[Shave] Error updating shave video URL (by id):", err);
          }
        }

        // Save the video title to local DB as soon as it's available so that
        // if the workflow fails before the final output step, we already have
        // a meaningful title rather than the "Untitled" placeholder. Once the work item exists
        // (the upload was retried), the shave has the work item's title.
        if (uploadResult.data.title && state.executing_task.status !== "completed") {
          try {
            await ipcClient.shave.update(shaveId, {
              title: uploadResult.data.title,
            });
          } catch (err) {
            console.error("[Shave] Error updating shave title from upload result:", err);
          }
        }
      }
    }

    if (!isWorkflowReadyForFinalOutput(state)) {
      return;
    }

    const executingPayload = parseWorkflowStepPayload(state.executing_task);
    const finalOutput = getStringValue(executingPayload, "finalOutput");
    if (typeof finalOutput === "undefined") {
      return;
    }

    // #861 AC#5: include the required post-creation stage failure in the dedupe key so a
    // successful retry of a previously-failed required stage (e.g. metadata-only retry, which
    // reuses the identical finalOutput) is NOT skipped — it must re-run to upgrade the persisted
    // status from Failed to the AI's reported success once all required stages complete.
    const postCreationFailure = requiredPostCreationStageFailure(state);
    const finalUpdatedKey = `${finalOutput}:${postCreationFailure?.stage ?? "none"}`;
    if (finalUpdatedKeysRef.current.get(shaveId) === finalUpdatedKey) {
      return;
    }
    finalUpdatedKeysRef.current.set(shaveId, finalUpdatedKey);

    try {
      const parsedOutput = parseShaveOutput(finalOutput);

      if (parsedOutput) {
        // #861 AC#3/#5: a failed required post-creation stage overrides the AI's "success"
        // so the persisted shave status doesn't claim a clean completion. This shares the
        // single source of truth with FinalResultPanel's warning badge, so the persisted
        // status and the on-screen badge can never disagree.
        const shaveStatus =
          parsedOutput.status === ShaveStatus.Completed && postCreationFailure
            ? ShaveStatus.Failed
            : parsedOutput.status;

        await ipcClient.shave.update(shaveId, {
          shaveStatus,
          // Without a link, keep the one the backend may have saved from the portal's record.
          ...(parsedOutput.workItemUrl ? { workItemUrl: parsedOutput.workItemUrl } : {}),
        });
      }
    } catch (error) {
      console.error("[Shave] Failed to save/update shave record::", error);
      toast.error(i18n.t("home:shave.updateFailed"), {
        description: i18n.t("home:shave.updateFailedDescription", {
          error: formatErrorMessage(error),
        }),
      });
    }
  }, []);

  /**
   * Listen for workflow completion and update shave
   * For Recordings: finish recording -> create shave with video file metadata -> update youtube url after upload completes -> update shave with final output
   * For YouTube URLs: input youtube url -> create shave with url, without video file metadata -> attach video file after upload completes -> update shave with final output
   */
  useEffect(() => {
    return ipcClient.workflow.onProgressNeo((data: unknown) => {
      const progress = parseWorkflowProgressNeoPayload(data);
      if (!progress.shaveId || !progress.state) {
        return;
      }

      void handleWorkflowProgressNeo(progress.shaveId, progress.state);
    });
  }, [handleWorkflowProgressNeo]);

  return {
    saveRecording,
    checkExistingShave,
  };
}
