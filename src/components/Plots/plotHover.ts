import { createContext, useContext, useSyncExternalStore } from "react";

/** The reading time under the pointer, and the chart it is over. */
export interface PlotHover {
  time: number;
  groupId: string;
}

/**
 * Shares the hovered time between the charts of a plot, so every chart draws
 * its cursor at the same moment. Charts subscribe to it, so moving the pointer
 * re-renders the charts and not the whole plot.
 */
export function createPlotHoverStore() {
  let hover: PlotHover | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => hover,
    set(next: PlotHover | undefined) {
      if (next?.time === hover?.time && next?.groupId === hover?.groupId) {
        return;
      }
      hover = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type PlotHoverStore = ReturnType<typeof createPlotHoverStore>;

export const PlotHoverContext = createContext<PlotHoverStore | null>(null);

const fallbackStore = createPlotHoverStore();

export function usePlotHoverStore() {
  return useContext(PlotHoverContext) ?? fallbackStore;
}

export function usePlotHover() {
  const store = usePlotHoverStore();
  return useSyncExternalStore(store.subscribe, store.get);
}
