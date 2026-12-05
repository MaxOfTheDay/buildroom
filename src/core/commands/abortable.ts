/**
 * Resolve with `undefined` as soon as `signal` aborts, so Cancel returns at once even while a
 * worker call is still busy. The worker's late result is ignored (and its meshes freed by mesh-gc).
 */
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) return Promise.resolve(undefined);
  return new Promise<T | undefined>((resolve, reject) => {
    const stop = () => resolve(undefined);
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
