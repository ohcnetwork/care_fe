import { Button } from "@/components/ui/button";

import {
  type ButtonLinkStyleProps,
  disabledButtonProps,
} from "@/components/Common/ButtonLink";

import { HrefLink, type HrefLinkProps } from "@/lib/router/HrefLink";

interface ButtonHrefLinkProps
  extends Omit<HrefLinkProps, "href">, ButtonLinkStyleProps {
  /** The URL. Without one, it renders a disabled `<button>`. */
  href: string | undefined;
}

/**
 * An `HrefLink` styled as a `Button`, for a URL that is built at runtime.
 * While `disabled`, or without an `href`, it renders a disabled `<button>`.
 * For a known route, use `ButtonLink`.
 */
export function ButtonHrefLink({
  variant,
  size,
  className,
  disabled,
  href,
  children,
  ...props
}: ButtonHrefLinkProps) {
  if (disabled || href === undefined) {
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
      <HrefLink href={href} {...props}>
        {children}
      </HrefLink>
    </Button>
  );
}
