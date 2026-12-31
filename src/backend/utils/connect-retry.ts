import { retryOnce } from "./async-utils";

const CONNECT_RETRY_DELAY_MS = 1000;

/** The connection was never opened, so the server cannot have received the request. */
export function isConnectError(error: unknown): boolean {
  // Node tries every address of a host, and has one error for each when none of them answers.
  if (error instanceof AggregateError) {
    return error.errors.length > 0 && error.errors.every(isConnectError);
  }
  if (!(error instanceof Error)) return false;
  if ("syscall" in error && (error.syscall === "connect" || error.syscall === "getaddrinfo")) {
    return true;
  }
  if ("code" in error && error.code === "UND_ERR_CONNECT_TIMEOUT") return true;
  // `fetch` only says "fetch failed" and keeps the reason in the cause.
  return isConnectError(error.cause);
}

/**
 * Sends a request once more when the connection could not be opened. Any other failure is not
 * repeated, because the server may have processed the request.
 */
export function retryOnConnectError<T>(send: () => Promise<T>): Promise<T> {
  return retryOnce(send, CONNECT_RETRY_DELAY_MS, isConnectError);
}

/** A `fetch` with a second try, whose error names the server instead of only "fetch failed". */
export const fetchWithConnectRetry: typeof fetch = async (input, init) => {
  try {
    return await retryOnConnectError(() => fetch(input, init));
  } catch (error) {
    if (!isConnectError(error)) throw error;
    const { host } = new URL(input instanceof Request ? input.url : input);
    throw new Error(`Could not connect to ${host}. Check your network connection and try again.`, {
      cause: error,
    });
  }
};
