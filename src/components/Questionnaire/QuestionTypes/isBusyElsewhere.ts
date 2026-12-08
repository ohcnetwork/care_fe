/**
 * Focus in a field, or in an open dialog or popup: someone is busy there, so
 * a question's add picker shouldn't open by itself and take the focus.
 */
export function isBusyElsewhere() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  // A popup that is closing (such as the questionnaire picker that just
  // added this form) is done with.
  if (active.closest("[data-closed], [data-ending-style]")) return false;
  return (
    active.isContentEditable ||
    active.matches("input, textarea, select") ||
    !!active.closest('[role="dialog"], [role="alertdialog"]')
  );
}
