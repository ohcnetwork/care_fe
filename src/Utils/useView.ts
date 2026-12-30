import { useSyncExternalStore } from "react";

const VIEW_CHANGED = "care:view-changed";

function subscribe(onChange: () => void) {
  // Storage events only reach other tabs. Notify local subscribers as well.
  window.addEventListener("storage", onChange);
  window.addEventListener(VIEW_CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(VIEW_CHANGED, onChange);
  };
}

export function useView(
  name: string,
  defaultView: string,
): [string, (view: string) => void] {
  const view = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(name) || defaultView,
    () => defaultView,
  );
  const updateView = (newView: string) => {
    localStorage.setItem(name, newView);
    window.dispatchEvent(new Event(VIEW_CHANGED));
  };
  return [view, updateView];
}
