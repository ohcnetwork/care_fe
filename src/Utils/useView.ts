import { setLocalStorageItem } from "@/Utils/storage";
import { useEffect, useRef, useState } from "react";

export function useView(
  name: string,
  defaultView: string,
): [string, (view: string) => void] {
  const [view, setView] = useState(() => {
    return localStorage.getItem(name) || defaultView;
  });
  // Follow only real storage changes, so a choice that failed to save isn't undone.
  const lastStoredRef = useRef(localStorage.getItem(name));
  const updateView = (newView: string) => {
    if (setLocalStorageItem(name, newView)) {
      lastStoredRef.current = newView;
    }
    setView(newView);
  };
  useEffect(() => {
    const interval = setInterval(() => {
      const storedView = localStorage.getItem(name);
      if (storedView !== lastStoredRef.current) {
        lastStoredRef.current = storedView;
        setView(storedView || defaultView);
      }
    }, 100);
    return () => {
      clearInterval(interval);
    };
  }, [name, defaultView]);
  return [view, updateView];
}
