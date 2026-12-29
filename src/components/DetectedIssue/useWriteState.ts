import { useState } from "react";

/**
 * State that belongs to a write action: an open dialog, or the record chosen
 * for removal. When write access goes away (the encounter ended, a role
 * changed), the state goes back to `initial`. Thus the dialog closes, and it
 * does not come back if write access returns.
 */
export function useWriteState<T>(canWrite: boolean, initial: T) {
  const [state, setState] = useState(initial);
  // Reset while rendering: an effect would paint the stale dialog once more.
  if (!canWrite && !Object.is(state, initial)) setState(initial);
  return [canWrite ? state : initial, setState] as const;
}
