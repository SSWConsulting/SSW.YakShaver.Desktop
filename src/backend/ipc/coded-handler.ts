import { type IpcErrorEnvelope, toIpcErrorEnvelope } from "../../shared/utils/app-error";

/**
 * Wraps an IPC handler that reports failures by throwing, so that an AppError keeps its code. The
 * renderer's ipcClient turns the envelope back into the thrown error.
 */
export function withErrorCode<Args extends unknown[], Result>(
  handler: (...args: Args) => Result | Promise<Result>,
): (...args: Args) => Promise<Result | IpcErrorEnvelope> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      const envelope = toIpcErrorEnvelope(error);
      if (envelope) return envelope;
      throw error;
    }
  };
}
