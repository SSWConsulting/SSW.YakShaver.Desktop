import type { ToolApprovalDecision } from "./mcp";

export type InteractionType = "tool_approval" | "confirmation" | "input" | "project_selection";

export interface InteractionRequest<T = unknown> {
  requestId: string;
  type: InteractionType;
  payload: T;
  autoApproveAt?: number;
  message?: string;
}

export interface InteractionResponse<T = unknown> {
  requestId: string;
  data: T;
}

export interface ToolApprovalPayload {
  toolName: string;
  args: unknown;
}

export interface ProjectSelectionPayload {
  /** The AI's suggestion. Missing when no project matched, so the user has to choose one. */
  selectedProject?: {
    id: string;
    name: string;
    description?: string;
    reason: string;
    source?: "local" | "remote";
    /** False when the AI is only guessing, so the user has to confirm even with auto-approve on. */
    confident: boolean;
  };
  allProjects: {
    id: string;
    name: string;
    description?: string;
    source?: "local" | "remote";
  }[];
  /** The portal's projects could not be loaded, so `allProjects` only holds the local prompts. */
  portalUnavailable?: boolean;
}

/**
 * What the user did with the project/prompt confirmation dialog.
 *
 * `stop` is the dialog's Stop button: the user aborted the whole run rather than picking a
 * prompt, so the workflow must end instead of silently continuing with the AI's suggestion.
 */
export type ProjectSelectionResponse = { kind: "select"; projectId: string } | { kind: "stop" };

// Re-export decision type for convenience
export type { ToolApprovalDecision };
