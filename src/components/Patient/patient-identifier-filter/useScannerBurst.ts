import { useRef, type KeyboardEvent } from "react";

/**
 * Handheld scanners send keys a few ms apart, but a busy page can delay them.
 * People don't type a whole patient id this fast; the global wedge hook
 * allows 500 ms.
 */
const SCAN_KEY_GAP_MS = 100;

/**
 * Tells a handheld scanner's Enter from a typed one in a focused input. The
 * global `useBarcodeScanner` ignores inputs, so the search checks itself:
 * the whole value arrived in one rapid burst, and Enter followed at once.
 */
export function useScannerBurst() {
  const burst = useRef({ text: "", last: 0 });

  const reset = () => {
    burst.current = { text: "", last: 0 };
  };

  const read = (event: KeyboardEvent<HTMLInputElement>) => {
    // When the key was pressed, not when a busy page got to it.
    const now = event.timeStamp;
    const { text, last } = burst.current;
    if (event.key === "Enter") {
      reset();
      return !event.shiftKey && now - last <= SCAN_KEY_GAP_MS * 2 ? text : "";
    }
    if (event.key === "Shift") return "";
    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      burst.current = {
        text: (now - last <= SCAN_KEY_GAP_MS ? text : "") + event.key,
        last: now,
      };
    } else {
      reset();
    }
    return "";
  };

  return { read, reset };
}
