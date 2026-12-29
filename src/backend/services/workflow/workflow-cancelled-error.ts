import { AppError } from "../../../shared/utils/app-error";

/**
 * Thrown when the user aborts an in-flight workflow from one of the interaction dialogs
 * (project/prompt confirmation, tool approval). Its message is phrased as an outcome rather than a
 * fault: nothing went wrong, the user simply ended the run.
 *
 * Callers distinguish this from a genuine failure so the stop is not reported to telemetry
 * as an error — the stage is still marked failed so the run visibly ends and stays retryable.
 */
export class WorkflowCancelledError extends AppError<"workflow.stoppedByUser"> {
  constructor() {
    super("workflow.stoppedByUser");
    this.name = "WorkflowCancelledError";
  }
}
