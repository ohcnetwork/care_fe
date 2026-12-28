/**
 * The primary handle on a question or section card's left border, level
 * with its title. The card must be `relative`; with the card's `p-3.5`
 * the handle spans the title's first line (`text-base`).
 */
export function CardHandle() {
  return (
    <span
      aria-hidden
      className="absolute top-3.5 -left-px h-6 w-1 rounded-r-full bg-primary-600"
    />
  );
}
