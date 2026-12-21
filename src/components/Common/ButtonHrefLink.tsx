import type { Ref } from "react";

import { Button } from "@/components/ui/button";

import {
  type ButtonLinkStyleProps,
  disabledButtonProps,
} from "@/components/Common/ButtonLink";

import { HrefLink, type HrefLinkProps } from "@/lib/router/HrefLink";

interface ButtonHrefLinkProps extends HrefLinkProps, ButtonLinkStyleProps {
  ref?: Ref<HTMLAnchorElement>;
}

/**
 * An `HrefLink` styled as a `Button`, for a URL that is built at runtime.
 * While `disabled`, it renders a disabled `<button>` that keeps the link's
 * `ref`, `className`, `style`, `id`, `title`, `aria-*` and `data-*` props.
 * For a known route, use `ButtonLink`.
 */
export function ButtonHrefLink({
  variant,
  size,
  className,
  style,
  disabled,
  ref,
  children,
  ...props
}: ButtonHrefLinkProps) {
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
      <HrefLink ref={ref} {...props}>
        {children}
      </HrefLink>
    </Button>
  );
}
