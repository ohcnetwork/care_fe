/**
 * Writes to localStorage, returning false instead of throwing when the browser
 * refuses (storage full, damaged, or blocked). Not for values the session
 * needs, such as auth tokens: those should fail visibly.
 */
export function setLocalStorageItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Whether an error is the browser's storage being full. */
export function isStorageFullError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" ||
      // Firefox before version 88
      error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

/**
 * Whether an error thrown by a storage write is the browser refusing it: full,
 * blocked (`SecurityError`), or a damaged Firefox store (`NS_ERROR_*`). Only
 * for errors known to come from a storage write.
 */
export function isStorageWriteError(error: unknown): boolean {
  return (
    isStorageFullError(error) ||
    (error instanceof DOMException &&
      (error.name === "SecurityError" || error.name.startsWith("NS_ERROR_")))
  );
}
