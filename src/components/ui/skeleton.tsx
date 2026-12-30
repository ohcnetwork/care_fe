/**
 * @name skeleton
 * @description Use to show a placeholder while content is loading.
 * @dependencies none
 * @type registry:ui
 */
import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "bg-muted animate-pulse rounded-md in-[.animate-pulse]:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
