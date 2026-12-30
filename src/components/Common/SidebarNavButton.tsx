import type { ComponentProps } from "react";

import { SidebarMenuButton, useSidebar } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function SidebarNavButton({
  tooltip,
  ...props
}: ComponentProps<typeof SidebarMenuButton>) {
  const { state, isMobile } = useSidebar();
  const button = <SidebarMenuButton {...props} />;
  if (!tooltip) return button;

  const content = {
    hidden: state !== "collapsed" || isMobile,
    ...(typeof tooltip === "string" ? { children: tooltip } : tooltip),
  };

  // Keep the trigger mounted across layout changes so focus stays on the link.
  return (
    <Tooltip disabled={content.hidden === true}>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right" align="center" {...content} />
    </Tooltip>
  );
}
