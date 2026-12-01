import { createLink } from "@tanstack/react-router";
import type { ComponentPropsWithRef } from "react";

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

// What a disabled button keeps of the link's props: its id, title,
// accessible name and data attributes (such as `data-shortcut-id`).
const KEPT_WHEN_DISABLED =
  /^(id|title|aria-(?!disabled$|current$).+|data-(?!status$).+)$/;

/**
 * The props of a link that its disabled `<button>` keeps. An anchor cannot be
 * disabled, and `Button`'s disabled styles match only a `<button>`, so a
 * disabled button link renders a real `<button>`.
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
  disabled,
  children,
  ...props
}: ButtonAnchorProps) {
  if (disabled) {
    return (
      <Button
        {...disabledButtonProps(props)}
        variant={variant}
        size={size}
        className={className}
        disabled
      >
        {children}
      </Button>
    );
  }
  return (
    <Button variant={variant} size={size} className={className} asChild>
      <a {...props}>{children}</a>
    </Button>
  );
}

/**
 * A `Link` styled as a `Button`. It takes `Link`'s props (`to`, `params`,
 * `search`, …), checked against the route tree, and `Button`'s `variant` and
 * `size`. While `disabled`, it renders a disabled `<button>`.
 *
 * For a URL built at runtime, use `ButtonHrefLink`.
 *
 * @example
 * <ButtonLink variant="outline" to="/facility/$facilityId/settings" params={{ facilityId }}>
 *   {t("settings")}
 * </ButtonLink>
 */
export const ButtonLink = createLink(ButtonAnchor);
