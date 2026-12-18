import { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A centred message on the stage: why a file isn't shown and what to do. */
export function ViewerMessage({
  media,
  title,
  description,
  children,
  dark = false,
}: {
  media: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
  dark?: boolean;
}) {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div
        role="status"
        className="flex max-w-md flex-col items-center gap-4 text-center"
      >
        {media}
        <div className="flex flex-col gap-1.5">
          <h3
            className={cn(
              "text-lg font-semibold",
              dark ? "text-neutral-50" : "text-foreground",
            )}
          >
            {title}
          </h3>
          <p
            className={cn(
              "text-sm text-balance",
              dark ? "text-neutral-300" : "text-muted-foreground",
            )}
          >
            {description}
          </p>
        </div>
        {children && (
          <div className="mt-1 flex flex-wrap justify-center gap-2">
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
