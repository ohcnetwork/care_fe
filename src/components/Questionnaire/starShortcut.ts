import { isAppleDevice } from "@/Utils/utils";

/*
 * Ctrl+D (⌘D on a Mac) stars the highlighted option of a picker's list: the
 * browser's own key for starring a page. Not Alt+F, which opens the browser's
 * menu on Windows and Linux.
 */

/** The shortcut, for `aria-keyshortcuts`. */
export const STAR_SHORTCUT_ARIA = isAppleDevice ? "Meta+D" : "Control+D";

/** The keys, as a hint shows them. */
export const STAR_SHORTCUT_KEYS = isAppleDevice ? ["⌘", "D"] : ["Ctrl", "D"];

/** Whether a key press is the star shortcut. */
export function isStarShortcut(event: {
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}) {
  if (event.code !== "KeyD" || event.altKey || event.shiftKey) return false;
  return isAppleDevice
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}
