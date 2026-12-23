import { useEffect, useState } from 'react';

/**
 * Debounces a fast-changing value (search-as-you-type). The delay can itself
 * depend on the value - e.g. `searchDebounceMs(query)` from lib/virtualList.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (delayMs <= 0) {
      setDebounced(value);
      return undefined;
    }
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
