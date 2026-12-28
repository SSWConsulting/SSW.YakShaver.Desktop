import type { BackendMessageCode } from "../../../shared/types/backend-message";
import { AppError } from "../../../shared/utils/app-error";
import type { MCPTerminationReason } from "../mcp/mcp-orchestrator";

interface NoWorkItemOptions {
  verificationUnavailable?: boolean;
}

function getNoWorkItemCode(reason: MCPTerminationReason, options: NoWorkItemOptions) {
  // A tool succeeded but there was no judge model to confirm it. The item MAY exist, so we must
  // NOT claim "nothing was created / your connection is signed out" — that's actively false and
  // tends to make the user re-run and file a duplicate. Tell them to verify before retrying.
  if (options.verificationUnavailable) return "workflow.unverified";

  switch (reason) {
    case "length":
    case "max-iterations":
      return "workflow.outOfRoom";
    case "cancelled":
      return "workflow.stoppedByUser";
    case "content-filter":
      return "workflow.contentFiltered";
    case "timeout":
      return "workflow.taskTimedOut";
    default:
      return "workflow.noWorkItem";
  }
}

/**
 * Builds the user-facing error shown when the Executing Task stage finished but never actually
 * created a backlog item (#833), tailored to why the loop ended. Extracted as a pure function so
 * the message table is unit-testable without standing up the IPC handler.
 */
export function createNoWorkItemError(
  reason: MCPTerminationReason,
  options: NoWorkItemOptions = {},
) {
  return new AppError(getNoWorkItemCode(reason, options) satisfies BackendMessageCode);
}

export function formatNoWorkItemError(
  reason: MCPTerminationReason,
  options: NoWorkItemOptions = {},
): string {
  return createNoWorkItemError(reason, options).message;
}
