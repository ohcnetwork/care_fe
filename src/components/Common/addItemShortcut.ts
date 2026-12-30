import { isAppleDevice } from "@/Utils/utils";

/*
 * Shift+A opens a screen's add-item search from anywhere on it, such as a
 * row's quantity field (the standard in AGENTS.md; the dispense drawer is the
 * reference). It follows the app's Shift+letter style (Shift+D dispenses),
 * and no browser uses it. In a text field it stays a capital A.
 */

/** The shortcut, for `aria-keyshortcuts`. */
export const ADD_ITEM_SHORTCUT_ARIA = "Shift+A";

/** The keys, as a hint shows them. */
export const ADD_ITEM_SHORTCUT_KEYS = isAppleDevice
  ? ["⇧", "A"]
  : ["Shift", "A"];

/** Whether a key press is the add-item shortcut: not while typing text,
 *  where Shift+A is a capital A. A number field takes no letters. */
export function isAddItemShortcut(event: {
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  target: EventTarget | null;
}) {
  if (
    event.code !== "KeyA" ||
    !event.shiftKey ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  ) {
    return false;
  }
  const target = event.target;
  if (!(target instanceof HTMLElement)) return true;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) {
    return false;
  }
  return !(target instanceof HTMLInputElement) || target.type === "number";
}
