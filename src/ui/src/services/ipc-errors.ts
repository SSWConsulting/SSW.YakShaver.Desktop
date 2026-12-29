import { fromErrorInfo, isIpcErrorEnvelope } from "@shared/utils/app-error";

type ApiFunction = (...args: unknown[]) => unknown;

function isApiFunction(value: unknown): value is ApiFunction {
  return typeof value === "function";
}

function isApiGroup(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function throwIpcError(result: unknown): unknown {
  if (isIpcErrorEnvelope(result)) throw fromErrorInfo(result.ipcError);
  return result;
}

function wrap(value: unknown): unknown {
  if (isApiFunction(value)) {
    return (...args: unknown[]) => {
      const result = value(...args);
      return result instanceof Promise ? result.then(throwIpcError) : result;
    };
  }
  if (isApiGroup(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, wrap(child)]));
  }
  return value;
}

/**
 * Copies the preload API so that a coded error a handler returned as data is thrown again, code
 * included. It is a copy because contextBridge freezes the original, which rules out a Proxy too.
 */
export function restoreIpcErrors<Api>(api: Api): Api {
  // Every function keeps its signature: only an envelope, which isn't part of it, is handled here.
  return wrap(api) as Api;
}
