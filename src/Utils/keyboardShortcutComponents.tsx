import { Kbd } from "@/components/ui/kbd";

import {
  OptionPressedContext,
  useShortcutDisplay,
} from "@/context/ShortcutContext";
import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import { use } from "react";

const keyboardShortcutBadgeVariants = cva("", {
  variants: {
    variant: {
      default: "",
      primary: "",
      classic_primary: "",
      secondary: "",
      destructive: "",
    },
    position: {
      "top-right": "absolute top-1 right-1",
      "bottom-right": "absolute bottom-1 right-1",
      "top-left": "absolute top-1 left-1",
      "bottom-left": "absolute bottom-1 left-1",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

type KeyboardShortcutBadgeVariant = VariantProps<
  typeof keyboardShortcutBadgeVariants
>["variant"];

interface KeyboardShortcutBadgeProps {
  shortcut: string | undefined;
  className?: string;
  position?: "top-right" | "bottom-right" | "top-left" | "bottom-left";
  alwaysShow?: boolean;
  actionId?: string;
  variant?: KeyboardShortcutBadgeVariant;
}

/**
 * A reusable component that displays keyboard shortcuts as a small badge.
 * By default, no positioning is applied - use className or position prop for styling.
 */
export function KeyboardShortcutBadge({
  shortcut,
  className,
  position,
  alwaysShow = true,
  actionId,
  variant = "default",
}: KeyboardShortcutBadgeProps &
  VariantProps<typeof keyboardShortcutBadgeVariants>) {
  const shouldShowVisually =
    shortcut && (alwaysShow || use(OptionPressedContext));

  return (
    <Kbd
      variant={
        variant === "primary" || variant === "classic_primary"
          ? "primary"
          : variant === "destructive"
            ? "destructive"
            : "default"
      }
      data-shortcut-id={actionId}
      className={cn(
        keyboardShortcutBadgeVariants({ variant, position }),
        className,
        !shouldShowVisually && "hidden",
      )}
    >
      {shouldShowVisually ? shortcut : undefined}
    </Kbd>
  );
}

/**
 * Simple component that takes an actionId and displays the keyboard shortcut badge
 * This is the simplest API - just pass the actionId and it handles everything
 * By default, no positioning is applied - use className or position prop for styling.
 *
 * This component automatically uses the current shortcut context hierarchy.
 */
export function ShortcutBadge({
  actionId,
  className,
  position,
  alwaysShow = true,
  variant = "default",
}: {
  actionId: string;
  className?: string;
  position?: "top-right" | "bottom-right" | "top-left" | "bottom-left";
  alwaysShow?: boolean;
  variant?: KeyboardShortcutBadgeVariant;
}) {
  const getShortcutDisplay = useShortcutDisplay();

  return (
    <KeyboardShortcutBadge
      shortcut={getShortcutDisplay(actionId)}
      className={className}
      position={position}
      alwaysShow={alwaysShow}
      actionId={actionId}
      variant={variant}
    />
  );
}
