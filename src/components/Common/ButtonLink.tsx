import { createLink } from "@tanstack/react-router";
import type { ComponentPropsWithRef, Ref } from "react";

import {
  Button,
  type ButtonSize,
  type ButtonVariant,
} from "@/components/ui/button";

export interface ButtonLinkStyleProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Renders a disabled `<button>` instead of the link. */
  disabled?: boolean;
}

// What a disabled button keeps of the link's other props: its id, title,
// accessible name and data attributes (such as `data-shortcut-id`). Link-only
// attributes and the link's handlers are dropped.
const KEPT_WHEN_DISABLED =
  /^(id|title|aria-(?!disabled$|current$).+|data-(?!status$).+)$/;

/**
 * The props of a link that its disabled `<button>` keeps, besides `ref`,
 * `className` and `style`. An anchor cannot be disabled, and `Button`'s
 * disabled styles match only a `<button>`, so a disabled button link renders a
 * real `<button>`.
 */
export function disabledButtonProps(props: object) {
  return Object.fromEntries(
    Object.entries(props).filter(([key]) => KEPT_WHEN_DISABLED.test(key)),
  );
}

interface ButtonAnchorProps
  extends ComponentPropsWithRef<"a">, ButtonLinkStyleProps {}

function ButtonAnchor({
  variant,
  size,
  className,
  style,
  disabled,
  ref,
  children,
  ...props
}: ButtonAnchorProps) {
  if (disabled) {
    return (
      <Button
        {...disabledButtonProps(props)}
        // A ref from a trigger (`TooltipTrigger asChild`, …) gets the button.
        ref={ref as Ref<HTMLButtonElement>}
        variant={variant}
        size={size}
        className={className}
        style={style}
        disabled
      >
        {children}
      </Button>
    );
  }
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      style={style}
      asChild
    >
      <a ref={ref} {...props}>
        {children}
      </a>
    </Button>
  );
}

/**
 * A `Link` styled as a `Button`. It takes `Link`'s props (`to`, `params`,
 * `search`, …), checked against the route tree, and `Button`'s `variant` and
 * `size`. While `disabled`, it renders a disabled `<button>` that keeps the
 * link's `ref`, `className`, `style`, `id`, `title`, `aria-*` and `data-*`
 * props.
 *
 * For a URL built at runtime, use `ButtonHrefLink`.
 *
 * @example
 * <ButtonLink variant="outline" to="/facility/$facilityId/settings" params={{ facilityId }}>
 *   {t("settings")}
 * </ButtonLink>
 */
export const ButtonLink = createLink(ButtonAnchor);
