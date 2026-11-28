/**
 * Executes a promise with an enforced timeout, returning `fallback` if it exceeds `ms`.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeoutPromise = new Promise<T>((resolveTimeout) => {
    timer = setTimeout(() => resolveTimeout(fallback), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * Maps over `items` with a bounded number of concurrent workers.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let idx = 0;

  async function runNext(): Promise<void> {
    while (idx < items.length) {
      const currentIdx = idx++;
      results[currentIdx] = await worker(items[currentIdx]);
    }
  }

  const workerCount = Math.max(1, Math.min(Math.max(1, limit), items.length));
  await Promise.all(Array.from({ length: workerCount }, () => runNext()));
  return results;
}

/**
 * Cooperatively yields control back to the Node.js event loop.
 */
export function yieldToEventLoop(delayMs = 0): Promise<void> {
  if (delayMs > 0) {
    return new Promise<void>((resolveYield) => setTimeout(resolveYield, delayMs));
  }
  return new Promise<void>((resolveYield) => setImmediate(resolveYield));
}
