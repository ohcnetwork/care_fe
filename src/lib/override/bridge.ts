/**
 * Plug → host bridge for the component-override registry.
 *
 * Federated plug bundles run in their own module graph and cannot import
 * from `@/lib/override` directly. To let them register overrides, we expose
 * a minimal surface on `window.__careOverrides`:
 *
 *   window.__careOverrides.addComponent(key, { component, condition?, … })
 *   window.__careOverrides.chaining   // overrides of one component compose
 *
 * Imported once as a side effect from `./index.ts` so the global is in
 * place before any plug manifest evaluates.
 */
import { addOverride } from "./registry";

declare global {
  interface Window {
    __careOverrides?: {
      /** Register a component override. Mirrors `addOverride` from the registry. */
      addComponent: typeof addOverride;
      /**
       * Overrides of one component compose: an override's `__base` is the
       * next override that applies, not always the registered component. A
       * plug can check this before it takes a priority above another plug's
       * override, which a host without chaining would then never render.
       */
      chaining: true;
    };
  }
}

if (typeof window !== "undefined") {
  window.__careOverrides = {
    addComponent: addOverride,
    chaining: true,
  };
}
