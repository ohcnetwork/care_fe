import { useEffect, useRef } from "react";

/**
 * A ref to a signal that aborts when the component unmounts. Use it to stop
 * work that must not go on after its dialog closes.
 */
export function useUnmountSignal() {
  const signal = useRef<AbortSignal>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    signal.current = controller.signal;
    return () => controller.abort();
  }, []);

  return signal;
}
