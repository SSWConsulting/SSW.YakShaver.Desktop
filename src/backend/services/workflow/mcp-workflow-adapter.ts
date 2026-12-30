import type { MCPStep } from "../../../shared/types/mcp";
import { ProgressStage as WorkflowProgressStage } from "../../../shared/types/workflow";
import type {
  ExecutingTaskPayload,
  OrchestratorBackend,
} from "../../../shared/types/workflow-payloads";
import { toErrorInfo } from "../../../shared/utils/app-error";
import type { WorkflowStateManager } from "./workflow-state-manager";

export class McpWorkflowAdapter {
  private steps: MCPStep[] = [];
  private workflowManager: WorkflowStateManager;

  constructor(
    workflowManager: WorkflowStateManager,
    initialContext?: {
      transcriptText?: string;
      intermediateOutput?: unknown;
      orchestrator?: OrchestratorBackend;
    },
  ) {
    this.workflowManager = workflowManager;

    // Initialize payload with context and empty steps
    if (initialContext) {
      this.updatePayload({
        ...initialContext,
        steps: [],
      });
    }
  }

  public onStep = (step: MCPStep): void => {
    this.steps.push(step);
    this.updatePayload({ steps: this.steps });
  };

  private getPayload(): ExecutingTaskPayload {
    const rawPayload = this.workflowManager.getStepState(
      WorkflowProgressStage.EXECUTING_TASK,
    ).payload;
    if (!rawPayload) return { steps: [] };

    try {
      return JSON.parse(rawPayload) as ExecutingTaskPayload;
    } catch {
      return { steps: [] };
    }
  }

  private updatePayload(update: Partial<ExecutingTaskPayload>) {
    const current = this.getPayload();
    const newPayload = { ...current, ...update };
    // Maintain in_progress status while updating steps
    this.workflowManager.updateStagePayload(
      WorkflowProgressStage.EXECUTING_TASK,
      newPayload,
      "in_progress",
    );
  }

  public complete(finalResult: unknown, finalOutput?: string) {
    const payload = {
      ...this.getPayload(),
      mcpResult: typeof finalResult === "string" ? finalResult : JSON.stringify(finalResult),
      finalOutput,
    };
    this.workflowManager.completeStage(WorkflowProgressStage.EXECUTING_TASK, payload);
  }

  /**
   * Marks the Executing Task stage as failed while preserving the drafted result so the user
   * can still see what the model produced. Used when the loop finished but never actually
   * created a backlog item (#833).
   *
   * Pass `cancelled` when the loop ended because the user hit Stop in the tool-approval dialog,
   * so the UI can present it as a deliberate stop instead of a failure.
   */
  public fail(
    finalResult: unknown,
    finalOutput: string | undefined,
    error: string | Error,
    { cancelled = false }: { cancelled?: boolean } = {},
  ) {
    // Snapshot the streamed steps + orchestrator badge BEFORE failStage() clobbers the payload:
    // failStage records the error + telemetry but REPLACES the stage payload with just { error }.
    const existing = this.getPayload();
    this.workflowManager.failStage(WorkflowProgressStage.EXECUTING_TASK, error, {
      cancelled,
    });
    // Re-attach the snapshotted result afterwards (keeping the failed status and the error) so the
    // user can still see the streamed steps, the orchestrator badge, and what the model produced.
    const payload = {
      ...existing,
      ...toErrorInfo(error),
      ...(cancelled ? { cancelled: true } : {}),
      mcpResult: typeof finalResult === "string" ? finalResult : JSON.stringify(finalResult),
      finalOutput,
    };
    this.workflowManager.updateStagePayload(
      WorkflowProgressStage.EXECUTING_TASK,
      payload,
      "failed",
    );
  }
}
