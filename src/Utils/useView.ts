import { setLocalStorageItem } from "@/Utils/storage";
import { useEffect, useRef, useState } from "react";

/** The stored view, or undefined when the browser blocks storage. */
function readStoredView(name: string): string | null | undefined {
  try {
    return localStorage.getItem(name);
  } catch {
    return undefined;
  }
}

export function useView(
  name: string,
  defaultView: string,
): [string, (view: string) => void] {
  const [initialStored] = useState(() => readStoredView(name));
  const [view, setView] = useState(initialStored || defaultView);
  // Follow only real storage changes, so a choice that failed to save isn't undone.
  const lastStoredRef = useRef(initialStored ?? null);
  const updateView = (newView: string) => {
    if (setLocalStorageItem(name, newView)) {
      lastStoredRef.current = newView;
    }
    setView(newView);
  };
  useEffect(() => {
    const interval = setInterval(() => {
      const storedView = readStoredView(name);
      if (storedView === undefined || storedView === lastStoredRef.current) {
        return;
      }
      lastStoredRef.current = storedView;
      setView(storedView || defaultView);
    }, 100);
    return () => {
      clearInterval(interval);
    };
  }, [name, defaultView]);
  return [view, updateView];
}
