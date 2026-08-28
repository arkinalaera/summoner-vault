import { useCallback, useState } from "react";

/** useState persisted to localStorage (JSON). Falls back to memory when storage is unavailable. */
export function useLocalStorage<T>(key: string, initialValue: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initialValue : (JSON.parse(raw) as T);
    } catch {
      return initialValue;
    }
  });

  const update = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const resolved = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
        try {
          localStorage.setItem(key, JSON.stringify(resolved));
        } catch {
          /* ignore quota / privacy errors */
        }
        return resolved;
      });
    },
    [key],
  );

  return [value, update];
}
