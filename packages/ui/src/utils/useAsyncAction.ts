import { useCallback, useRef, useState } from 'react';

/**
 * Wraps any async callback with automatic in-flight pending state and duplicate-click protection.
 */
export function useAsyncAction<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult> | TResult,
) {
  const [pending, setPending] = useState(false);
  const inFlightRef = useRef(false);

  const run = useCallback(
    async (...args: TArgs): Promise<TResult | undefined> => {
      if (inFlightRef.current) return undefined;
      inFlightRef.current = true;
      setPending(true);
      try {
        return await fn(...args);
      } finally {
        inFlightRef.current = false;
        setPending(false);
      }
    },
    [fn],
  );

  return { run, pending };
}

/**
 * Tracks multiple keyed async operations independently (e.g. per-card Fork / Install / Restore buttons).
 */
export function usePendingKeys() {
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set());
  const inFlightRef = useRef<Set<string>>(new Set());

  const runKey = useCallback(async <T,>(key: string, fn: () => Promise<T> | T): Promise<T | undefined> => {
    if (inFlightRef.current.has(key)) return undefined;
    inFlightRef.current.add(key);
    setKeys(new Set(inFlightRef.current));
    try {
      return await fn();
    } finally {
      inFlightRef.current.delete(key);
      setKeys(new Set(inFlightRef.current));
    }
  }, []);

  const isPending = useCallback((key: string) => keys.has(key), [keys]);
  const hasAny = keys.size > 0;

  return { runKey, isPending, hasAny, pendingKeys: keys };
}
