import { createContext, useContext, useLayoutEffect } from "react";

// Each mounted question registers while a clinician's edit is still being
// resolved into a response. Removing a question releases its registration.
export const PendingAnswerContext = createContext<(() => () => void) | null>(
  null,
);

export function usePendingAnswer(pending: boolean) {
  const register = useContext(PendingAnswerContext);
  useLayoutEffect(() => {
    if (pending) return register?.();
  }, [pending, register]);
}
