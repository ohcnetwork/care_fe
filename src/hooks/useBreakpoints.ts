import { useSyncExternalStore } from "react";

type Breakpoints =
  "xs" | "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "4k";

// Ensure that the breakpoint widths are sorted in ascending order.
const BREAKPOINT_WIDTH: Record<Breakpoints, number> = {
  xs: 480,
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
  "3xl": 1920,
  "4xl": 2560,
  "4k": 3840,
};

const BREAKPOINTS = Object.keys(BREAKPOINT_WIDTH) as Breakpoints[];

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

/** The largest breakpoint the window reaches, as a primitive so that React
 * re-renders consumers only when it changes, not on every resize. */
function getBreakpointIndex() {
  const width = window.innerWidth;
  let index = -1;
  while (
    index + 1 < BREAKPOINTS.length &&
    width >= BREAKPOINT_WIDTH[BREAKPOINTS[index + 1]]
  )
    index++;
  return index;
}

/**
 * Returns the value mapped to the current breakpoint. Mobile-first.
 *
 * @param map A map of breakpoints to values.
 * @param defaultValue The default value.
 * @returns The value mapped to the current breakpoint.
 */
export default function useBreakpoints<T>(
  map: Partial<Record<Breakpoints, T>> & { default: T },
) {
  const index = useSyncExternalStore(subscribe, getBreakpointIndex);

  for (let i = index; i >= 0; i--) {
    if (BREAKPOINTS[i] in map) return map[BREAKPOINTS[i]] ?? map.default;
  }
  return map.default;
}
