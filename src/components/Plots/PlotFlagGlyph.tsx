import { cn } from "@/lib/utils";

import type { RangeDirection, ReadingFlag } from "./referenceRange";

/**
 * The outline of an out-of-range mark centred on (cx, cy): ▲ high, ▼ low,
 * ◆ when the direction is not known. Charts, tables and flags share it, so
 * a reading looks the same everywhere, in greyscale and in print.
 */
export function markPath(
  cx: number,
  cy: number,
  size: number,
  direction?: RangeDirection,
) {
  if (direction === "high") {
    return `M${cx},${cy - size}L${cx + size},${cy + size * 0.8}L${cx - size},${cy + size * 0.8}Z`;
  }
  if (direction === "low") {
    return `M${cx},${cy + size}L${cx + size},${cy - size * 0.8}L${cx - size},${cy - size * 0.8}Z`;
  }
  return `M${cx},${cy - size}L${cx + size},${cy}L${cx},${cy + size}L${cx - size},${cy}Z`;
}

/**
 * A flag's mark beside text: one for out of range, two for critical (▲▲),
 * as monitors count their alarm's stars, so critical does not rest on
 * colour. In the colour of the text around it. Nothing for normal readings.
 */
export function PlotFlagGlyph({
  flag,
  className,
}: {
  flag?: ReadingFlag;
  className?: string;
}) {
  if (!flag || flag.severity === "normal") return null;
  const count = flag.severity === "critical" ? 2 : 1;
  return (
    <svg
      viewBox={`0 0 ${count * 9 + 1} 10`}
      width={count * 9 + 1}
      height={10}
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      {Array.from({ length: count }, (_, index) => (
        <path
          key={index}
          d={markPath(5 + index * 9, 5, 4, flag.direction)}
          className="fill-current"
        />
      ))}
    </svg>
  );
}
