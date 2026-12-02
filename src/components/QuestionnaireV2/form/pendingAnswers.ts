import { createContext, useContext, useLayoutEffect } from "react";

// Each mounted question registers while a clinician's edit is still being
// resolved into a response. Removing a question releases its registration.
// Only FillPageBody provides this context and holds Save meanwhile. Without a
// provider, registering does nothing and a form saves without waiting, so
// another form that renders these questions needs to provide it too.
export const PendingAnswerContext = createContext<(() => () => void) | null>(
  null,
);

export function usePendingAnswer(pending: boolean) {
  const register = useContext(PendingAnswerContext);
  useLayoutEffect(() => {
    if (pending) return register?.();
  }, [pending, register]);
}
