export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Runs `attempt`, and once more after `delayMs` when it fails with an error `shouldRetry` accepts. */
export async function retryOnce<T>(
  attempt: () => Promise<T>,
  delayMs: number,
  shouldRetry: (error: unknown) => boolean = () => true,
): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    if (!shouldRetry(error)) throw error;
    console.warn("[retryOnce] Failed, trying once more:", error);
    await delay(delayMs);
    return await attempt();
  }
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label?: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const msg = label ? `Timeout waiting for ${label}` : "Operation timed out";
      console.warn(`[withTimeout] ${msg} after ${ms}ms`);
      reject(new Error(msg));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
