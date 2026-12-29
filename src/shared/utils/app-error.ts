import enBackend from "../locales/en/backend.json";
import {
  type BackendMessageArgs,
  type BackendMessageCode,
  type ErrorInfo,
  isBackendMessageCode,
  type MessageCodeFields,
  type SerializedParams,
} from "../types/backend-message";

function render(code: BackendMessageCode, params: SerializedParams): string {
  const [group, name] = code.split(".");
  const messages: Record<string, Record<string, string>> = enBackend;
  return messages[group][name].replace(/\{\{(\w+)\}\}/g, (_match, key: string) =>
    String(params[key]),
  );
}

/** The English text of a backend message, for logs, telemetry and non-UI callers such as the CLI. */
export function formatBackendMessage<Code extends BackendMessageCode>(
  ...[code, params]: BackendMessageArgs<Code>
): string {
  return render(code, params ?? {});
}

/** A message that isn't an error: its English text and the code that lets the UI translate it. */
export function codedMessage<Code extends BackendMessageCode>(
  ...[code, params]: BackendMessageArgs<Code>
): MessageCodeFields & { message: string } {
  return {
    message: render(code, params ?? {}),
    messageCode: code,
    ...(params ? { messageParams: params } : {}),
  };
}

/** An error the UI can translate. Its message is the English text. */
export class AppError<Code extends BackendMessageCode = BackendMessageCode> extends Error {
  readonly code: Code;
  readonly params: SerializedParams;

  constructor(...[code, params]: BackendMessageArgs<Code>) {
    super(render(code, params ?? {}));
    this.code = code;
    this.params = params ?? {};
  }
}

/** The fields a failed IPC result or workflow stage carries for an error. */
export function toErrorInfo(error: unknown): ErrorInfo {
  if (!(error instanceof AppError)) {
    if (error instanceof Error) return { error: error.message };
    return { error: typeof error === "object" ? JSON.stringify(error) : String(error) };
  }
  return {
    error: error.message,
    errorCode: error.code,
    ...(Object.keys(error.params).length > 0 ? { errorParams: error.params } : {}),
  };
}

/** Rebuilds the error from its fields. Without a known code it is a plain Error. */
export function fromErrorInfo({ error, errorCode, errorParams }: ErrorInfo): Error {
  if (!isBackendMessageCode(errorCode)) return new Error(error);
  // The params come from toErrorInfo, so they belong to this code.
  return new AppError(...([errorCode, errorParams] as BackendMessageArgs<BackendMessageCode>));
}

/**
 * A coded error returned by an IPC handler as data. Electron passes on only the message of an error
 * that a handler throws, so the code would be lost.
 */
export interface IpcErrorEnvelope {
  ipcError: ErrorInfo;
}

export function toIpcErrorEnvelope(error: unknown): IpcErrorEnvelope | null {
  return error instanceof AppError ? { ipcError: toErrorInfo(error) } : null;
}

export function isIpcErrorEnvelope(value: unknown): value is IpcErrorEnvelope {
  return typeof value === "object" && value !== null && "ipcError" in value;
}
