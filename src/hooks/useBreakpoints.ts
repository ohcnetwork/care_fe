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

function subscribe(onResize: () => void) {
  window.addEventListener("resize", onResize);
  return () => window.removeEventListener("resize", onResize);
}

/**
 * Returns the value mapped to the current breakpoint. Mobile-first.
 *
 * @param map A map of breakpoints to values.
 * @returns The value mapped to the current breakpoint.
 */
export default function useBreakpoints<T>(
  map: Partial<Record<Breakpoints, T>> & { default: T },
) {
  // Subscribe to the matching key so resizing within a layout (including
  // height-only changes from the mobile keyboard) does not rerender the caller.
  const breakpoint = useSyncExternalStore(subscribe, () => {
    const width = window.innerWidth;
    let match: Breakpoints | "default" = "default";
    for (const key of Object.keys(map) as (keyof typeof map)[]) {
      if (key !== "default" && width >= BREAKPOINT_WIDTH[key]) {
        match = key;
      }
    }
    return match;
  });

  return map[breakpoint] ?? map.default;
}
