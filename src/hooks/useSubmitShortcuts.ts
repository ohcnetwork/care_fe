import { type KeyboardEvent, useCallback, useEffect, useRef } from "react";

import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";

/** A printed label that submits the open form when scanned. */
export const SUBMIT_SCAN_CODE = "CARE-SUBMIT";

/**
 * What a scan field held before the submit label was scanned into it, or null
 * when it wasn't. Scanners type in the wrong case while Caps Lock is on.
 */
export const beforeSubmitScan = (value: string) => {
  const text = value.trim();
  return text.toUpperCase().endsWith(SUBMIT_SCAN_CODE)
    ? text.slice(0, -SUBMIT_SCAN_CODE.length)
    : null;
};

export const isSubmitScan = (value: string) => beforeSubmitScan(value) === "";

/**
 * Submits a form from the keyboard or a scanner: Shift+Enter from anywhere in
 * it, fields included, and a scanned submit label while no field has focus.
 * Spread the result on the form's container. Fields that take scans check
 * their own value with `beforeSubmitScan` or `isSubmitScan`.
 */
export function useSubmitShortcuts(onSubmit: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const submit = useRef(onSubmit);
  useEffect(() => {
    submit.current = onSubmit;
  });

  useBarcodeScanner({
    onScan: useCallback((code: string) => {
      if (!isSubmitScan(code)) return false;
      submit.current();
      return true;
    }, []),
    // Keys aimed at the form's dialog (or the form on a page), or at nothing.
    // Pickers take typed letters as a search, so a scan there isn't ours.
    filter: useCallback(({ target }: globalThis.KeyboardEvent) => {
      if (target === document.body) return true;
      const area = ref.current?.closest("[role=dialog]") ?? ref.current;
      return (
        target instanceof Element &&
        !!area?.contains(target) &&
        !target.closest("[role=combobox], [role=listbox]")
      );
    }, []),
    preventDefault: false,
    // Bluetooth scanners on a busy page can be slower than the default.
    timeout: 100,
  });

  // Global shortcuts skip text fields. Popup fields (camera, pickers) render
  // outside the container, so they keep their own Enter.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key !== "Enter" ||
      !e.shiftKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.nativeEvent.isComposing ||
      !(e.target instanceof Node) ||
      !e.currentTarget.contains(e.target)
    )
      return;
    e.preventDefault();
    onSubmit();
  };

  return { ref, onKeyDown };
}
