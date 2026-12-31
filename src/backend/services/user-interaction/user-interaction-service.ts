import { randomUUID } from "node:crypto";
import { BrowserWindow } from "electron";
import type {
  InteractionRequest,
  ProjectSelectionPayload,
  ProjectSelectionResponse,
  ToolApprovalDecision,
  ToolApprovalPayload,
} from "../../../shared/types/user-interaction";
import type { ManualLoopOptions } from "../mcp/backlog-orchestrator";
import { UserSettingsStorage } from "../storage/user-settings-storage";

const WAIT_MODE_AUTO_APPROVE_DELAY_MS = 15_000;
const MAX_SHAVE_AUTO_APPROVE_ENTRIES = 1_000;

interface PendingInteraction {
  request: InteractionRequest;
  autoApproveDelayMs?: number;
  resolve: (response: unknown) => void;
}

interface InteractionOptions {
  message?: string;
  shaveId?: string;
  /** Aborted when the run that asks has ended, which closes the question. */
  signal?: AbortSignal;
  /** Wraps the wait for the answer, so that it does not count towards the run's time limit. */
  waitForUser?: ManualLoopOptions["waitForUser"];
}

export class UserInteractionService {
  private static instance: UserInteractionService;
  /** Open questions in the order they were asked. The UI shows one dialog, for the first of them. */
  private pendingInteractions: PendingInteraction[] = [];
  /** Per-shave auto-approve flags, keyed by shave ID. Persists across retries for the same shave. */
  private shaveAutoApproveMap = new Map<string, boolean>();

  private constructor() {}

  /**
   * Enable auto-approve for a specific shave.
   * Called at the start of initial processing (processVideoSource).
   * Persists across retries for the same shave ID.
   * Evicts the oldest entry when the map exceeds MAX_SHAVE_AUTO_APPROVE_ENTRIES.
   */
  public setShaveAutoApprove(shaveId: string): void {
    this.shaveAutoApproveMap.set(shaveId, true);
    if (this.shaveAutoApproveMap.size > MAX_SHAVE_AUTO_APPROVE_ENTRIES) {
      // Map iterates in insertion order — delete the oldest entry
      const oldest = this.shaveAutoApproveMap.keys().next().value;
      if (oldest !== undefined) {
        this.shaveAutoApproveMap.delete(oldest);
      }
    }
  }

  private isAutoApproveActive(shaveId?: string): boolean {
    return shaveId !== undefined && (this.shaveAutoApproveMap.get(shaveId) ?? false);
  }

  public static getInstance(): UserInteractionService {
    if (!UserInteractionService.instance) {
      UserInteractionService.instance = new UserInteractionService();
    }
    return UserInteractionService.instance;
  }

  /**
   * Request approval for a tool execution from the user
   */
  public async requestToolApproval(
    toolName: string,
    args: unknown,
    options?: InteractionOptions,
  ): Promise<ToolApprovalDecision> {
    const settings = await UserSettingsStorage.getInstance().getSettingsAsync();
    const mode = settings?.toolApprovalMode || "ask";

    if (mode === "yolo" || this.isAutoApproveActive(options?.shaveId)) {
      return { kind: "approve" };
    }

    const payload: ToolApprovalPayload = {
      toolName,
      args,
    };

    return this.request<ToolApprovalDecision>("tool_approval", payload, {
      ...options,
      autoApproveDelayMs: mode === "wait" ? WAIT_MODE_AUTO_APPROVE_DELAY_MS : undefined,
    });
  }

  /**
   * Request confirmation for a project selection. Without a suggested project there is nothing to
   * approve automatically, so every approval mode waits for the user's choice.
   */
  public async requestProjectSelection(
    payload: ProjectSelectionPayload,
    options?: InteractionOptions,
  ): Promise<ProjectSelectionResponse> {
    // A wrong project puts the work item in the wrong place, so only the user can settle a doubt.
    if (!payload.selectedProject?.confident) {
      return this.request<ProjectSelectionResponse>("project_selection", payload, options);
    }

    const settings = await UserSettingsStorage.getInstance().getSettingsAsync();
    const mode = settings?.toolApprovalMode || "ask";

    if (mode === "yolo" || this.isAutoApproveActive(options?.shaveId)) {
      return {
        kind: "select",
        projectId: payload.selectedProject.id,
      };
    }

    return this.request<ProjectSelectionResponse>("project_selection", payload, {
      ...options,
      autoApproveDelayMs: mode === "wait" ? WAIT_MODE_AUTO_APPROVE_DELAY_MS : undefined,
    });
  }

  /**
   * Generic method to request interaction from the user via IPC
   */
  private async request<TResponse>(
    type: InteractionRequest["type"],
    payload: unknown,
    options?: InteractionOptions & { autoApproveDelayMs?: number },
  ): Promise<TResponse> {
    const { signal, message, autoApproveDelayMs, waitForUser } = options ?? {};
    const requestId = randomUUID();
    const close = () =>
      this.resolveInteraction(requestId, { kind: "deny_stop" } satisfies ToolApprovalDecision);

    const answer = new Promise<TResponse>((resolve) => {
      this.pendingInteractions.push({
        request: { requestId, type, payload, message },
        autoApproveDelayMs,
        resolve: (response) => resolve(response as TResponse),
      });
    });
    if (this.pendingInteractions.length === 1) this.showCurrentRequest();

    if (signal?.aborted) close();
    signal?.addEventListener("abort", close);
    try {
      return await (waitForUser ? waitForUser(() => answer) : answer);
    } finally {
      signal?.removeEventListener("abort", close);
    }
  }

  /** The question the UI should show now. A window that was reloaded asks for it. */
  public getCurrentRequest(): InteractionRequest | null {
    return this.pendingInteractions[0]?.request ?? null;
  }

  /**
   * Handle a response coming back from the frontend
   */
  public resolveInteraction(requestId: string, responseData: unknown): boolean {
    const index = this.pendingInteractions.findIndex(
      ({ request }) => request.requestId === requestId,
    );
    if (index === -1) {
      return false;
    }

    const [interaction] = this.pendingInteractions.splice(index, 1);
    interaction.resolve(responseData);
    if (index === 0) this.showCurrentRequest();
    return true;
  }

  /**
   * Cancel all pending interactions (e.g. when session ends)
   */
  public cancelAllPending(reason = "Session cancelled"): void {
    const cancelled = this.pendingInteractions;
    this.pendingInteractions = [];
    for (const { request, resolve } of cancelled) {
      // For tool approvals, we can default to deny
      // For generic requests, we might need a specific error or cancellation type
      // Here we assume most current usage is tool approval capable of handling 'deny_stop'
      // If the promise expects a different type, this might need refinement or casting
      try {
        resolve({ kind: "deny_stop", feedback: reason });
      } catch (e) {
        console.error(`Failed to cancel interaction ${request.requestId}`, e);
      }
    }
    this.showCurrentRequest();
  }

  /** Tells every window which question to show, or to close the dialog when none is left. */
  private showCurrentRequest(): void {
    const current = this.pendingInteractions[0];
    // The countdown starts now, not when the question was still waiting behind another one.
    if (current?.autoApproveDelayMs !== undefined) {
      current.request.autoApproveAt = Date.now() + current.autoApproveDelayMs;
    }
    const request = this.getCurrentRequest();
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send("user-interaction:request", request);
      }
    }
  }
}
