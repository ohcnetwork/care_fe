import { useCallback, useSyncExternalStore } from "react";

import { LocalStorageKeys } from "@/common/constants";

const CHANGE_EVENT = "care:selected-patient";

function subscribe(onChange: () => void) {
  // Other tabs fire "storage"; this tab fires the custom event below.
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const read = () => localStorage.getItem(LocalStorageKeys.selectedPatientKey);

export function clearSelectedPatientId() {
  localStorage.removeItem(LocalStorageKeys.selectedPatientKey);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useSelectedPatientId() {
  const selectedId = useSyncExternalStore(subscribe, read, () => null);

  const setSelectedId = useCallback((id: string) => {
    localStorage.setItem(LocalStorageKeys.selectedPatientKey, id);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return [selectedId, setSelectedId] as const;
}
