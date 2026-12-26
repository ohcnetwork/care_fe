import { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The floating bar of view tools at the bottom of the stage. */
export function ViewerToolbar({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={cn(
        "absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-0.5 rounded-xl border bg-background/95 p-1 text-foreground shadow-lg shadow-black/25 backdrop-blur-sm md:flex",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function ViewerToolbarSeparator() {
  return <span aria-hidden className="mx-1 h-5 w-px bg-border" />;
}
