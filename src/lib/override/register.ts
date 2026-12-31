import React, { Component, useContext } from "react";

import { OverrideContext, ResolutionContext, StackContext } from "./contexts";
import {
  getEntry,
  matchingOverrides,
  registerComponent,
  resolveWithStack,
} from "./registry";
import type { AnyProps, Override, RenderStackNode } from "./types";

type AnyComponent = React.ComponentType<AnyProps>;

/**
 * The links made so far, by the override component and then by its base. A
 * link is made once for each pair, so it is the same component on every
 * render, and when a plugin's override is registered again, and React keeps
 * the state under it.
 */
const chainLinks = new WeakMap<
  AnyComponent,
  WeakMap<AnyComponent, AnyComponent>
>();

/**
 * Renders an override component with `base` as its `__base`: what the
 * override above it in the chain gets as its own `__base`.
 */
function chainLink(
  key: string,
  component: AnyComponent,
  base: AnyComponent,
): AnyComponent {
  let byBase = chainLinks.get(component);
  if (!byBase) {
    byBase = new WeakMap();
    chainLinks.set(component, byBase);
  }

  let link = byBase.get(base);
  if (!link) {
    const ChainedOverride = (props: AnyProps) =>
      React.createElement(component, { ...props, __base: base });
    ChainedOverride.displayName = `Override(${key})`;
    // What the link stands for, for an override that has to look at what is
    // under it: rendering `__override_component__` with `__base_component__`
    // as its `__base` is the same as rendering the link.
    ChainedOverride.__override_component__ = component;
    ChainedOverride.__base_component__ = base;
    link = ChainedOverride;
    byBase.set(base, link);
  }
  return link;
}

/**
 * The `__base` of the override being rendered: the overrides that apply
 * below it, each falling through to the next, and the registered component
 * under the last. Several overrides of one component so compose, the highest
 * priority outermost, instead of the first one hiding the rest.
 */
function baseBelow(
  key: string,
  rendered: AnyComponent,
  matching: Override[],
  registered: AnyComponent,
): AnyComponent {
  const index = matching.findIndex(
    (override) => override.component === rendered,
  );
  // A component registered more than once is in the chain once: it must
  // not be rendered under itself.
  const above = new Set([rendered]);
  const below: AnyComponent[] = [];
  for (const { component } of index === -1 ? [] : matching.slice(index + 1)) {
    if (above.has(component)) continue;
    above.add(component);
    below.push(component);
  }
  return below.reduceRight(
    (base, component) => chainLink(key, component, base),
    registered,
  );
}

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
    override: AnyComponent;
    base: AnyComponent;
  },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidUpdate(previous: { override: AnyComponent; base: AnyComponent }) {
    if (
      this.state.hasError &&
      (previous.override !== this.props.override ||
        previous.base !== this.props.base)
    ) {
      this.setState({ hasError: false });
    }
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
      // Inject __base so an override can fall through to the next override
      // that applies, or to the original component when there is none
      if (Component !== BaseComponent) {
        const base = baseBelow(
          key,
          Component as AnyComponent,
          matchingOverrides(key, overrideContext, null),
          BaseComponent as AnyComponent,
        );
        const overrideElement = React.createElement(Component, {
          ...props,
          __base: base,
        });
        return React.createElement(
          OverrideErrorBoundary,
          { componentKey: key, override: Component as AnyComponent, base },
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

    // Inject __base so an override can fall through to the next override
    // that applies, or to the original component when there is none
    const isOverride = Component !== entry.base;
    const base = isOverride
      ? baseBelow(
          key,
          Component as AnyComponent,
          matchingOverrides(key, overrideContext, stack),
          entry.base,
        )
      : entry.base;
    const finalProps = isOverride ? { ...props, __base: base } : props;

    const rendered = React.createElement(Component, finalProps);

    // Provide the updated stack to children
    const withStack = React.createElement(
      StackContext.Provider,
      { value: stack },
      isOverride
        ? React.createElement(
            OverrideErrorBoundary,
            { componentKey: key, override: Component as AnyComponent, base },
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

/**
 * Type helper to extract props from a registered component
 */
export type RegisteredProps<T> =
  T extends React.ComponentType<infer P> ? P : never;
