import { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** An icon button with a tooltip naming it and, when it has one, its key. */
export function ViewerIconButton({
  label,
  shortcut,
  children,
  className,
  side = "bottom",
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "aria-label"> & {
  label: string;
  shortcut?: string;
  children: ReactNode;
  side?: "top" | "bottom";
}) {
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          className={cn(
            "text-muted-foreground hover:text-foreground",
            className,
          )}
          {...props}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
