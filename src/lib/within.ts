/**
 * What a read answers within a deadline, or null once it is late. A read that
 * finishes after the deadline still fills its cache; its failure is ignored
 * then rather than left unhandled.
 */
export async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  promise.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
