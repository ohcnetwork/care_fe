import React, { Component, useContext } from "react";

import { OverrideContext, ResolutionContext, StackContext } from "./contexts";
import { getEntry, registerComponent, resolveWithStack } from "./registry";
import type { AnyProps, RenderStackNode } from "./types";

/**
 * Lightweight error boundary for registered component overrides.
 *
 * If an override throws, this catches the error and renders the base
 * component instead — preventing a plugin bug from crashing the host app.
 */
class OverrideErrorBoundary extends Component<
  {
    children?: React.ReactNode;
    componentKey: string;
  },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(
      `[override] "${this.props.componentKey}" override crashed, falling back to base component:`,
      error,
      info,
    );
  }

  render() {
    if (this.state.hasError) {
      return React.createElement(
        "div",
        {
          className:
            "my-1 px-2 py-1 text-xs text-gray-400 border-l-2 border-gray-200",
        },
        "A plugin override for ",
        React.createElement("strong", null, this.props.componentKey),
        " encountered an error and was replaced with the default.",
      );
    }
    return this.props.children;
  }
}

/**
 * register() - Makes a component overrideable
 *
 * This is the runtime primitive that wraps a component so it becomes
 * context-aware and overrideable. You normally do NOT call it by hand:
 * every exported PascalCase component under `src/` is registered
 * automatically at build time by `plugins/autoRegisterComponents.ts`, which
 * rewrites the export to call register() for you. Just export the component
 * normally and its call sites stay unchanged.
 *
 * ```tsx
 * // You write this:
 * export function PatientCard(props: PatientCardProps) {
 *   return <div>Base Card</div>;
 * }
 *
 * // The build transform emits the registration; usage is unchanged:
 * <PatientCard patient={patient} />
 * ```
 *
 * See `docs/care-apps-plugin-overrides.md` ("Supported Export Forms") for the
 * export shapes the transform handles and the ones it deliberately skips.
 */
export function register<P extends AnyProps>(
  key: string,
  BaseComponent: React.ComponentType<P>,
): React.ComponentType<P> {
  // Register the component in the global registry
  registerComponent(key, BaseComponent);

  // Create the wrapper component
  function RegisteredComponent(props: P) {
    // Get contexts
    const resolutionMap = useContext(ResolutionContext);
    const parentStack = useContext(StackContext);
    const overrideContext = useContext(OverrideContext);

    const entry = getEntry(key);

    // If no entry (shouldn't happen) or no overrides, use base
    if (!entry || entry.overrides.length === 0) {
      return React.createElement(BaseComponent, props);
    }

    // 🚀 FAST PATH: No stack conditions - use precomputed resolution
    if (!entry.hasStackConditions) {
      const Component =
        (resolutionMap.get(key) as React.ComponentType<P>) || BaseComponent;
      // Inject __base so overrides can fall through to the original component
      if (Component !== BaseComponent) {
        const overrideElement = React.createElement(Component, {
          ...props,
          __base: BaseComponent,
        });
        return React.createElement(
          OverrideErrorBoundary,
          { componentKey: key },
          overrideElement,
        );
      }
      return React.createElement(Component, props);
    }

    // 🔥 STACK-AWARE PATH: Only when needed

    // Create new stack node (O(1) - linked list)
    const stack: RenderStackNode = {
      value: { name: key },
      parent: parentStack,
    };

    // Resolve with full context including stack
    const Component = resolveWithStack(
      key,
      overrideContext,
      stack,
    ) as React.ComponentType<P>;

    // Inject __base so overrides can fall through to the original component
    const isOverride = Component !== entry.base;
    const finalProps = isOverride ? { ...props, __base: entry.base } : props;

    const rendered = React.createElement(Component, finalProps);

    // Provide the updated stack to children
    const withStack = React.createElement(
      StackContext.Provider,
      { value: stack },
      isOverride
        ? React.createElement(
            OverrideErrorBoundary,
            { componentKey: key },
            rendered,
          )
        : rendered,
    );

    return withStack;
  }

  // Preserve display name for debugging
  RegisteredComponent.displayName = `Registered(${key})`;

  // Attach metadata for introspection
  (
    RegisteredComponent as unknown as { __override_key__: string }
  ).__override_key__ = key;
  (
    RegisteredComponent as unknown as {
      __base_component__: React.ComponentType<P>;
    }
  ).__base_component__ = BaseComponent;

  return RegisteredComponent;
}

// REACT_MFE_REGISTERED_COMPONENTS from runtime-env.js, else the build's value:
// the same merge as care.config.ts. This module doesn't import care.config.ts,
// whose imports reach component modules: that could be an import cycle.
const registeredComponents =
  (typeof window !== "undefined"
    ? window.__CARE_RUNTIME_ENV__?.REACT_MFE_REGISTERED_COMPONENTS
    : undefined) ??
  import.meta.env.REACT_MFE_REGISTERED_COMPONENTS ??
  "";
// `null` registers all of them ("*").
const registeredNames =
  registeredComponents.trim() === "*"
    ? null
    : new Set(registeredComponents.split(",").map((name) => name.trim()));

/**
 * The build transform (plugins/autoRegisterComponents.ts) calls this for each
 * component the build can register. It registers only those this deployment
 * lists, and returns the others unwrapped, so they cost nothing at render.
 */
export function autoRegister<P extends AnyProps>(
  key: string,
  BaseComponent: React.ComponentType<P>,
): React.ComponentType<P> {
  return registeredNames && !registeredNames.has(key)
    ? BaseComponent
    : register(key, BaseComponent);
}

/**
 * Type helper to extract props from a registered component
 */
export type RegisteredProps<T> =
  T extends React.ComponentType<infer P> ? P : never;
