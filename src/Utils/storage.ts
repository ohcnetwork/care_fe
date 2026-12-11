/**
 * Writes to localStorage when the browser allows it.
 *
 * A browser can refuse any write: its storage for the site is full (Firefox
 * shares one quota across every port of `localhost`), its storage files are
 * damaged, or it is in a private mode that disallows storage. A preference
 * that cannot be remembered must not crash the page that sets it, so callers
 * get `false` and carry on.
 *
 * Do not use this for values the session cannot work without, such as auth
 * tokens: let those writes throw, so the user sees the sign-in fail.
 */
export function setLocalStorageItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Whether an error is the browser refusing a storage write for lack of room. */
export function isStorageFullError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" ||
      // Firefox before version 88
      error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}
