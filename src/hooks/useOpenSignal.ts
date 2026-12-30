import { useEffect, useRef } from "react";

/**
 * A ref to a signal that aborts as soon as `open` turns false. Use it to stop
 * work that must not go on after its dialog closes. Unmounting is too late for
 * that: the content of a dialog stays mounted while the dialog animates out.
 */
export function useOpenSignal(open: boolean) {
  const signal = useRef<AbortSignal>(undefined);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    signal.current = controller.signal;
    return () => controller.abort();
  }, [open]);

  return signal;
}
